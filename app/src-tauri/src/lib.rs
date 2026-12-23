//! Lantern's Rust side: the only code that touches the file system (docs/plans/phase-5.md, "Reading the vault").
//!
//! Six commands, all read-only in the vault. Every path from the frontend is vault-relative, and is
//! canonicalised and refused unless it stays inside an allowed folder of the vault.

use serde::Serialize;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

/// The vault's own file types: the only ones "Open original" will hand to the shell (plan review P1).
const OPENABLE: &[&str] = &[
    "md", "txt", "csv", "pdf", "png", "jpg", "jpeg", "webp", "tif", "tiff", "bmp", "mp3", "m4a", "wav", "ogg",
    "opus", "flac", "mp4", "mov", "mkv", "webm",
];
const TEXT: &[&str] = &["md", "txt", "csv"];

struct AppState {
    vault: Mutex<Option<PathBuf>>,
    test_mode: bool,
    looks: Looks,
}

/// `--theme`, `--mode`, `--graph-style` and `--quality`, for this run only; the page checks them against its own lists.
#[derive(Serialize, Clone, Debug)]
struct Looks {
    theme: Option<String>,
    mode: Option<String>,
    graph_style: Option<String>,
    quality: Option<String>,
    graph_bench: bool,
    demo: Option<String>,
}

#[derive(Serialize)]
struct VaultInfo {
    path: Option<String>,
    test_mode: bool,
    #[serde(flatten)]
    looks: Looks,
}

#[derive(Serialize)]
struct Page {
    slug: String,
    text: String,
}

#[derive(Serialize)]
struct VaultData {
    graph: String,
    pages: Vec<Page>,
    raw_files: Vec<String>,
}

#[derive(Serialize, Debug, PartialEq)]
struct Source {
    kind: &'static str, // "text" | "extracted" | "none"
    text: String,
    has_original: bool,
}

/// A path as Windows' shell expects it: canonicalize adds `\\?\`, which some handlers can't open.
fn display(path: &Path) -> Result<String, String> {
    let s = path.to_str().ok_or("not a valid Unicode path")?;
    if s.starts_with(r"\\?\UNC\") {
        return Err("network paths aren't opened".into());
    }
    let plain = s.strip_prefix(r"\\?\").unwrap_or(s);
    // Only an ordinary drive path (C:\…): not \\?\Volume{…}\, a device path or a share (code review C7).
    let b = plain.as_bytes();
    if b.len() < 3 || !b[0].is_ascii_alphabetic() || b[1] != b':' || b[2] != b'\\' {
        return Err(format!("not a drive path: {plain}"));
    }
    Ok(plain.to_string())
}

/// Lowercased with `\` separators, for comparing canonical paths on a case-insensitive file system.
fn key(path: &Path) -> String {
    path.to_string_lossy().replace('/', "\\").to_lowercase()
}

/// The canonical path of the file `rel` inside `vault`, if it exists, is a file, and lies under one of
/// `allowed` (vault folders). Links are followed first, so the check is on where they really point.
fn resolve(vault: &Path, rel: &str, allowed: &[&str]) -> Result<PathBuf, String> {
    if rel.is_empty() || rel.contains(':') || rel.contains('\0') || rel.starts_with('/') || rel.starts_with('\\') {
        return Err(format!("refused path: {rel}"));
    }
    let base = fs::canonicalize(vault).map_err(|e| format!("vault: {e}"))?;
    let target = fs::canonicalize(base.join(rel)).map_err(|_| format!("not found: {rel}"))?;
    if !target.is_file() {
        return Err(format!("not a file: {rel}")); // a folder named x.md would open Explorer (code review C1)
    }
    let target_key = key(&target);
    for folder in allowed {
        let root = key(&base.join(folder));
        if target_key.starts_with(&(root.clone() + "\\")) {
            return Ok(target);
        }
    }
    Err(format!("outside the vault's {}: {rel}", allowed.join(", ")))
}

fn extension(rel: &str) -> String {
    Path::new(rel).extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default()
}

/// The raw file "Open original" may hand to the shell. Both the name asked for and the canonical target (a
/// symlink `ok.md` pointing at `run.exe` resolves to the .exe) must be one of the vault's own types (code review C1).
fn openable(vault: &Path, rel: &str) -> Result<String, String> {
    if !OPENABLE.contains(&extension(rel).as_str()) {
        return Err("not a file type the vault holds".into());
    }
    let target = resolve(vault, rel, &["raw"])?;
    if !OPENABLE.contains(&extension(&target.to_string_lossy()).as_str()) {
        return Err("it points at a file type the vault doesn't hold".into());
    }
    display(&target)
}

fn lock<'a>(state: &'a State<'_, AppState>) -> std::sync::MutexGuard<'a, Option<PathBuf>> {
    state.vault.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) // a panic elsewhere mustn't break every command
}

fn safe_url(url: &str) -> bool {
    // No control characters anywhere: they can't be in a real link, and would break lantern.log lines.
    if url.chars().any(|c| c.is_control()) {
        return false;
    }
    let lower = url.to_lowercase();
    lower.starts_with("http://") || lower.starts_with("https://") || lower.starts_with("mailto:")
}

/// A folder is a vault when it holds `wiki/` and `graph/graph.json`.
fn check_vault(dir: &Path) -> Result<PathBuf, String> {
    let canon = fs::canonicalize(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    if !canon.join("wiki").is_dir() || !canon.join("graph").join("graph.json").is_file() {
        return Err(format!("{} has no wiki/ or graph/graph.json", dir.display()));
    }
    Ok(canon)
}

/// Every file under `dir`, as vault-relative POSIX paths; dot-names and links are skipped.
fn list_files(vault: &Path, dir: &Path, out: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let Ok(meta) = fs::symlink_metadata(entry.path()) else { continue };
        if name.starts_with('.') || meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            list_files(vault, &entry.path(), out);
        } else if let Ok(rel) = entry.path().strip_prefix(vault) {
            out.push(rel.to_string_lossy().replace('\\', "/"));
        }
    }
}

fn read_text(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&bytes);
    Ok(text.strip_prefix('\u{feff}').unwrap_or(&text).replace("\r\n", "\n"))
}

fn load_vault(vault: &Path) -> Result<VaultData, String> {
    // Through resolve, like every other read, so a link can't pull in a file from outside (code review C2).
    let graph = read_text(&resolve(vault, "graph/graph.json", &["graph"])?)?;
    let mut pages = Vec::new();
    let mut names: Vec<String> = fs::read_dir(vault.join("wiki"))
        .map_err(|e| e.to_string())?
        .flatten()
        .filter(|e| e.file_type().map(|t| !t.is_symlink()).unwrap_or(false))
        .map(|e| e.file_name().to_string_lossy().to_string())
        .filter(|n| n.ends_with(".md"))
        .collect();
    names.sort();
    for name in names {
        let Ok(path) = resolve(vault, &format!("wiki/{name}"), &["wiki"]) else { continue };
        pages.push(Page { slug: name.trim_end_matches(".md").to_string(), text: read_text(&path)? });
    }
    let mut raw_files = Vec::new();
    list_files(vault, &vault.join("raw"), &mut raw_files);
    raw_files.sort();
    Ok(VaultData { graph, pages, raw_files })
}

fn source_of(vault: &Path, rel: &str) -> Source {
    let none = Source { kind: "none", text: String::new(), has_original: false };
    let Some(under_raw) = rel.strip_prefix("raw/") else { return none };
    let ext = extension(rel);
    let original = resolve(vault, rel, &["raw"]);
    if TEXT.contains(&ext.as_str()) {
        return match original.and_then(|p| read_text(&p)) {
            Ok(text) => Source { kind: "text", text, has_original: true },
            Err(_) => none,
        };
    }
    if !OPENABLE.contains(&ext.as_str()) {
        return none;
    }
    // raw/docs/x.pdf -> extracted/docs/x.pdf.md, as lint_wiki.py maps it (plan review P6).
    match resolve(vault, &format!("extracted/{under_raw}.md"), &["extracted"]).and_then(|p| read_text(&p)) {
        Ok(text) => Source { kind: "extracted", text, has_original: original.is_ok() },
        Err(_) => Source { kind: "none", text: String::new(), has_original: original.is_ok() },
    }
}

fn log(app: &AppHandle, message: &str) {
    let Ok(dir) = app.path().app_log_dir() else { return };
    let _ = fs::create_dir_all(&dir);
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(dir.join("lantern.log")) {
        let _ = writeln!(f, "{secs} {message}");
    }
}

fn current(state: &State<AppState>) -> Result<PathBuf, String> {
    lock(&state).clone().ok_or_else(|| "no vault chosen".into())
}

#[tauri::command]
fn vault_path(state: State<AppState>) -> VaultInfo {
    let path = lock(&state).as_deref().and_then(|p| display(p).ok());
    VaultInfo { path, test_mode: state.test_mode, looks: state.looks.clone() }
}

#[tauri::command]
async fn choose_vault(app: AppHandle, state: State<'_, AppState>) -> Result<VaultInfo, String> {
    if state.test_mode {
        log(&app, "test mode: folder picker not opened");
        return Ok(vault_path(state));
    }
    // The picker runs here, so the frontend can ask for it but never name a folder itself (plan review P4).
    let Some(picked) = app.dialog().file().set_title("Choose your Lantern vault folder").blocking_pick_folder()
    else {
        return Ok(vault_path(state));
    };
    let dir = picked.into_path().map_err(|e| e.to_string())?;
    let vault = check_vault(&dir)?;
    let settings = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&settings).map_err(|e| e.to_string())?;
    let json = serde_json::json!({ "vault": display(&vault)? });
    fs::write(settings.join("settings.json"), json.to_string()).map_err(|e| e.to_string())?;
    log(&app, &format!("vault chosen: {}", display(&vault)?));
    *lock(&state) = Some(vault);
    Ok(vault_path(state))
}

#[tauri::command]
fn read_vault(app: AppHandle, state: State<AppState>) -> Result<VaultData, String> {
    let vault = current(&state)?;
    let data = load_vault(&vault);
    match &data {
        Ok(d) => log(&app, &format!("vault loaded: {} pages, {} raw files", d.pages.len(), d.raw_files.len())),
        Err(e) => log(&app, &format!("vault load failed: {e}")),
    }
    data
}

#[tauri::command]
fn read_source(app: AppHandle, state: State<AppState>, path: String) -> Result<Source, String> {
    let source = source_of(&current(&state)?, &path);
    if source.kind == "none" {
        log(&app, &format!("no source text: {path}"));
    }
    Ok(source)
}

#[tauri::command]
fn open_original(app: AppHandle, state: State<AppState>, path: String) -> Result<(), String> {
    let refuse = |why: String| {
        log(&app, &format!("refused to open {path}: {why}"));
        Err(why)
    };
    let shown = match openable(&current(&state)?, &path) {
        Ok(s) => s,
        Err(e) => return refuse(e),
    };
    if state.test_mode {
        log(&app, &format!("test mode: would open {shown}"));
        return Ok(());
    }
    log(&app, &format!("opening {shown}"));
    tauri_plugin_opener::open_path(shown, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_url(app: AppHandle, state: State<AppState>, url: String) -> Result<(), String> {
    let url = url.trim().to_string();
    if !safe_url(&url) {
        log(&app, &format!("refused link: {}", url.escape_debug())); // escaped: one log line per event
        return Err("only http, https and mailto links open".into());
    }
    if state.test_mode {
        log(&app, &format!("test mode: would open link {url}"));
        return Ok(());
    }
    tauri_plugin_opener::open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// A line from the page for the log: escaped and cut, so it stays one line per event, and marked as the page's own.
fn log_text(text: &str) -> String {
    format!("page: {}", text.chars().take(300).flat_map(char::escape_debug).collect::<String>())
}

/// Lines the page may still log in this run, so it can't fill the disk.
static LOG_LINES_LEFT: AtomicU32 = AtomicU32::new(500);

#[tauri::command]
fn log_line(app: AppHandle, text: String) {
    if LOG_LINES_LEFT.fetch_update(Ordering::Relaxed, Ordering::Relaxed, |n| n.checked_sub(1)).is_ok() {
        log(&app, &log_text(&text));
    }
}

/// `--test-mode` and `--vault <dir>` (docs/plans/phase-5.md, "UI testing").
fn parse_args(args: &[String]) -> (bool, Option<PathBuf>) {
    let test_mode = args.iter().any(|a| a == "--test-mode");
    let vault = args.iter().position(|a| a == "--vault").and_then(|i| args.get(i + 1)).map(PathBuf::from);
    (test_mode, vault)
}

/// The word after `name`, if it is a short lowercase name (`--theme glass`, `--mode light`).
fn word_flag(args: &[String], name: &str) -> Option<String> {
    let value = args.iter().position(|a| a == name).and_then(|i| args.get(i + 1))?;
    (value.len() <= 20 && !value.is_empty() && value.bytes().all(|b| b.is_ascii_lowercase())).then(|| value.clone())
}

/// `--graph-bench`: the speed page on invented pages. Only in test mode, and then no vault is opened.
fn bench_flag(args: &[String]) -> bool {
    parse_args(args).0 && args.iter().any(|a| a == "--graph-bench")
}

/// `--demo 1500` or `--demo 1500,120`: that many invented pages, made in the page itself. It turns test mode on and opens
/// no vault, whatever else is given; a missing or odd number becomes the page's own default.
fn demo_flag(args: &[String]) -> Option<String> {
    let k = args.iter().position(|a| a == "--demo")?;
    let size = args.get(k + 1).filter(|v| v.len() <= 12 && v.bytes().all(|b| b.is_ascii_digit() || b == b','));
    Some(size.cloned().unwrap_or_else(|| "1500".into()))
}

fn starting_vault(app: &AppHandle, flag: Option<PathBuf>) -> Option<PathBuf> {
    if let Some(dir) = flag {
        return check_vault(&dir).ok();
    }
    if cfg!(debug_assertions) {
        // Development opens the fake vault, never the real one (plan review P3).
        return check_vault(&Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("fixtures").join("vault")).ok();
    }
    let settings = app.path().app_config_dir().ok()?.join("settings.json");
    let json: serde_json::Value = serde_json::from_str(&fs::read_to_string(settings).ok()?).ok()?;
    check_vault(Path::new(json.get("vault")?.as_str()?)).ok()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let args: Vec<String> = std::env::args().collect();
    let (test_mode, flag) = parse_args(&args);
    let demo = demo_flag(&args);
    let test_mode = test_mode || demo.is_some();
    let looks = Looks {
        theme: word_flag(&args, "--theme"),
        mode: word_flag(&args, "--mode"),
        graph_style: word_flag(&args, "--graph-style"),
        quality: word_flag(&args, "--quality"),
        graph_bench: bench_flag(&args),
        demo,
    };
    tauri::Builder::default()
        // Initialised for its Rust API only: no capability grants any dialog:* permission to the page.
        .plugin(tauri_plugin_dialog::init())
        .setup(move |app| {
            let handle = app.handle().clone();
            let vault = if looks.graph_bench || looks.demo.is_some() || (test_mode && flag.is_none()) { None } else { starting_vault(&handle, flag.clone()) };
            log(&handle, &format!("started; test mode {test_mode}; vault {:?}; {looks:?}", vault.as_deref().map(display)));
            app.manage(AppState { vault: Mutex::new(vault), test_mode, looks: looks.clone() });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            vault_path,
            choose_vault,
            read_vault,
            read_source,
            open_original,
            open_url,
            log_line
        ])
        .run(tauri::generate_context!())
        .expect("error while running Lantern");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    struct TempVault(PathBuf);

    impl TempVault {
        fn new(name: &str) -> Self {
            let root = std::env::temp_dir().join(format!("lantern-test-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&root);
            for dir in ["wiki", "graph", "raw/notes", "raw/docs", "raw/.hidden", "extracted/docs"] {
                fs::create_dir_all(root.join(dir)).unwrap();
            }
            let files = [
                ("graph/graph.json", "{}"),
                ("wiki/a.md", "\u{feff}# A\r\n"),
                ("raw/notes/n.md", "note text"),
                ("raw/docs/x.pdf", "%PDF"),
                ("raw/run.exe", "MZ"),
                ("raw/.hidden/secret.md", "hidden"),
                ("raw/.gitkeep", ""),
                ("extracted/docs/x.pdf.md", "## Page 1\n\nhello"),
                ("extracted/docs/gone.m4a.md", "[00:00:00] hi"),
            ];
            for (rel, text) in files {
                fs::write(root.join(rel), text).unwrap();
            }
            TempVault(root)
        }
    }

    impl Drop for TempVault {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn resolve_keeps_paths_inside_allowed_folders() {
        let v = TempVault::new("resolve");
        assert!(resolve(&v.0, "raw/notes/n.md", &["raw"]).is_ok());
        assert!(resolve(&v.0, "RAW/Notes/N.md", &["raw"]).is_ok()); // case-insensitive, like NTFS
        for bad in ["raw/../wiki/a.md", "../outside.md", "raw/../../x", "/raw/notes/n.md", "\\raw\\notes\\n.md",
                    "C:/Windows/win.ini", "raw/notes/n.md:stream", "\\\\server\\share\\x", "\\\\?\\C:\\x", ""] {
            assert!(resolve(&v.0, bad, &["raw"]).is_err(), "{bad} should be refused");
        }
        assert!(resolve(&v.0, "wiki/a.md", &["raw"]).is_err());
        assert!(resolve(&v.0, "raw/missing.md", &["raw"]).is_err());
    }

    #[test]
    fn junction_pointing_out_is_refused() {
        let v = TempVault::new("junction");
        let outside = std::env::temp_dir().join(format!("lantern-outside-{}", std::process::id()));
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("secret.md"), "secret").unwrap();
        let link = v.0.join("raw").join("escape");
        let made = Command::new("cmd").args(["/C", "mklink", "/J"]).arg(&link).arg(&outside).output().unwrap();
        assert!(made.status.success(), "mklink failed: {:?}", made);
        assert!(resolve(&v.0, "raw/escape/secret.md", &["raw"]).is_err());
        let mut listed = Vec::new();
        list_files(&v.0, &v.0.join("raw"), &mut listed);
        assert!(!listed.iter().any(|p| p.contains("escape")), "junctions aren't listed: {listed:?}");
        let _ = fs::remove_dir(&link);
        let _ = fs::remove_dir_all(&outside);
    }

    #[test]
    fn sources_map_raw_to_extracted() {
        let v = TempVault::new("source");
        assert_eq!(source_of(&v.0, "raw/notes/n.md"), Source { kind: "text", text: "note text".into(), has_original: true });
        let pdf = source_of(&v.0, "raw/docs/x.pdf");
        assert_eq!((pdf.kind, pdf.has_original), ("extracted", true));
        assert!(pdf.text.contains("## Page 1"));
        let gone = source_of(&v.0, "raw/docs/gone.m4a"); // the recording is absent, its transcript isn't
        assert_eq!((gone.kind, gone.has_original), ("extracted", false));
        assert_eq!(source_of(&v.0, "raw/run.exe").kind, "none");
        assert_eq!(source_of(&v.0, "wiki/a.md").kind, "none");
        assert_eq!(source_of(&v.0, "raw/../wiki/a.md").kind, "none");
    }

    #[test]
    fn vault_listing_and_pages() {
        let v = TempVault::new("listing");
        let data = load_vault(&fs::canonicalize(&v.0).unwrap()).unwrap();
        assert_eq!(data.raw_files, vec!["raw/docs/x.pdf", "raw/notes/n.md", "raw/run.exe"]);
        assert_eq!(data.pages.len(), 1);
        assert_eq!((data.pages[0].slug.as_str(), data.pages[0].text.as_str()), ("a", "# A\n")); // BOM and CRLF gone
        assert!(check_vault(&v.0).is_ok());
        assert!(check_vault(&v.0.join("raw")).is_err());
    }

    #[test]
    fn openable_types_and_urls() {
        for ext in ["exe", "bat", "ps1", "lnk", "html", "cmd", "js"] {
            assert!(!OPENABLE.contains(&ext), "{ext} must never be opened");
        }
        assert!(OPENABLE.contains(&extension("raw/docs/X.PDF").as_str()));
        for good in ["https://a.org", "HTTP://a.org", "mailto:a@b.org"] {
            assert!(safe_url(good), "{good}");
        }
        for bad in ["javascript:alert(1)", "file:///C:/x", "data:text/html,x", "ms-settings:", "\\\\server\\x"] {
            assert!(!safe_url(bad), "{bad}");
        }
        assert_eq!(display(Path::new(r"\\?\C:\v\raw\a.md")).unwrap(), r"C:\v\raw\a.md");
        assert!(display(Path::new(r"\\?\Volume{0a1b2c3d-0000-0000-0000-000000000000}\v\a.md")).is_err());
        assert!(!safe_url("https://a.org/\nforged log line"));
        assert!(display(Path::new(r"\\?\UNC\server\share\a.md")).is_err());
    }

    // Added after Neon's code review (docs/decisions.md, "Neon's review of the Phase 5 code").
    #[test]
    fn open_original_checks_what_the_path_really_is() {
        let v = TempVault::new("openable");
        assert!(openable(&v.0, "raw/notes/n.md").is_ok());
        assert!(openable(&v.0, "raw/run.exe").is_err());
        assert!(openable(&v.0, "wiki/a.md").is_err());
        fs::create_dir_all(v.0.join("raw").join("dir.md")).unwrap();
        assert!(openable(&v.0, "raw/dir.md").is_err(), "a folder named like a note isn't opened");
        assert_eq!(source_of(&v.0, "raw/dir.md").kind, "none");
        // A symlink named like a note that points at an .exe: needs Developer Mode or admin to create here.
        match std::os::windows::fs::symlink_file(v.0.join("raw").join("run.exe"), v.0.join("raw").join("ok.md")) {
            Ok(()) => assert!(openable(&v.0, "raw/ok.md").is_err(), "the link's target, run.exe, decides"),
            Err(e) => eprintln!("symlink not created ({e}); the canonical-target check is covered by run.exe above"),
        }
    }

    #[test]
    fn wiki_links_out_of_the_vault_are_not_read() {
        let v = TempVault::new("wikilinks");
        let outside = std::env::temp_dir().join(format!("lantern-outside-wiki-{}", std::process::id()));
        fs::create_dir_all(&outside).unwrap();
        let link = v.0.join("wiki").join("escape.md");
        let made = Command::new("cmd").args(["/C", "mklink", "/J"]).arg(&link).arg(&outside).output().unwrap();
        assert!(made.status.success(), "mklink failed: {:?}", made);
        let data = load_vault(&fs::canonicalize(&v.0).unwrap()).unwrap();
        assert_eq!(data.pages.iter().map(|p| p.slug.as_str()).collect::<Vec<_>>(), vec!["a"]);
        let _ = fs::remove_dir(&link);
        let _ = fs::remove_dir_all(&outside);
    }

    #[test]
    fn arguments() {
        let args: Vec<String> = ["lantern", "--test-mode", "--vault", "D:/v"].iter().map(|s| s.to_string()).collect();
        assert_eq!(parse_args(&args), (true, Some(PathBuf::from("D:/v"))));
        assert_eq!(parse_args(&["lantern".to_string()]), (false, None));
        let words = |s: &str| s.split(' ').map(String::from).collect::<Vec<_>>();
        assert_eq!(word_flag(&words("lantern --theme glass --mode light"), "--theme"), Some("glass".into()));
        assert_eq!(word_flag(&words("lantern --theme glass --mode light"), "--mode"), Some("light".into()));
        assert_eq!(word_flag(&words("lantern --theme"), "--theme"), None);
        assert_eq!(word_flag(&words("lantern --theme ../x"), "--theme"), None);
        assert_eq!(word_flag(&words("lantern --theme Glass"), "--theme"), None);
        assert!(bench_flag(&words("lantern --test-mode --graph-bench")));
        assert!(!bench_flag(&words("lantern --graph-bench")));
        assert_eq!(demo_flag(&words("lantern --demo 1500,120")), Some("1500,120".into()));
        assert_eq!(demo_flag(&words("lantern --demo --vault x")), Some("1500".into()));
        assert_eq!(demo_flag(&words("lantern --demo ../x")), Some("1500".into()));
        assert_eq!(demo_flag(&words("lantern --test-mode")), None);
    }

    #[test]
    fn page_log_lines_stay_one_short_line() {
        assert_eq!(log_text("graph: neural, high"), "page: graph: neural, high");
        assert_eq!(log_text("a\nb"), "page: a\\nb");
        assert_eq!(log_text(&"x".repeat(1000)).len(), 306);
    }
}
