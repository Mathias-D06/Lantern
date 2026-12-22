// Declaring the commands in the app manifest makes Tauri gate each one by a permission,
// so capabilities/default.json decides exactly what the frontend may call (plan review P4).
fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "vault_path",
            "choose_vault",
            "read_vault",
            "read_source",
            "open_original",
            "open_url",
            "log_line",
        ]),
    ))
    .expect("tauri build script failed");
}
