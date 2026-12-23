import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AppearanceDialog } from "./Appearance";
import { Dashboard } from "./Dashboard";
import { startGraphSession } from "./graph/settings";
import { GraphView } from "./GraphView";
import { PagePanel } from "./PagePanel";
import { SearchBox } from "./SearchBox";
import { shownMode, startSession, subscribe } from "./theme";
import { syncTitleBar } from "./titlebar";
import { chooseVault, readVault, vaultPath, type Vault, type VaultInfo } from "./vault";
import { backlinks } from "./wiki";

/** The vault error as one plain sentence; the technical detail stays in a collapsed box below it. */
function plainError(message: string): string {
  if (/no wiki|graph\.json/i.test(message) && !/JSON\.parse|token/i.test(message)) return "This folder isn't a Lantern vault.";
  if (/JSON|token/i.test(message)) return "The vault's graph file can't be read. Rebuilding the graph usually fixes it.";
  return "Something went wrong while reading the vault.";
}

const GraphBench = lazy(() => import("./graph/bench"));

type View = "dashboard" | "graph";
type Status = "loading" | "no-vault" | "ready" | "error";

export default function App() {
  const [status, setStatus] = useState<Status>("loading");
  const [vault, setVault] = useState<Vault | null>(null);
  const [testMode, setTestMode] = useState(false);
  const [bench, setBench] = useState<VaultInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("dashboard");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const loadIdRef = useRef(0);
  const demoRef = useRef<Vault | null>(null);
  const choosingRef = useRef(false);
  const errorHeadingRef = useRef<HTMLHeadingElement>(null);
  const sessionStartedRef = useRef(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [focusWanted, setFocusMode] = useState(false);
  // The mode on screen (system changes included), so the native title bar matches it.
  const mode = useSyncExternalStore(subscribe, shownMode);
  useEffect(() => syncTitleBar(mode), [mode]);

  const loadVault = useCallback(async (showLoading: boolean) => {
    const id = ++loadIdRef.current;
    if (showLoading) setStatus("loading");
    try {
      const info = await vaultPath();
      if (loadIdRef.current !== id) return;
      setTestMode(info.test_mode);
      // Once per run: test-mode storage and the --theme, --mode, --graph-style and --quality flags. The error card's Reload also shows the
      // loading state, and mustn't put the flags back over a change made since (code review, Phase 7).
      if (!sessionStartedRef.current) {
        sessionStartedRef.current = true;
        startSession(info);
        startGraphSession(info);
      }
      if (info.graph_bench) return setBench((b) => b ?? info); // the same object, so a window focus doesn't start it again
      if (!info.path && !info.demo) {
        setVault(null);
        setError(null);
        setSelectedSlug(null);
        setStatus("no-vault");
        return;
      }
      if (info.demo) demoRef.current ??= (await import("./graph/invent")).demoVault(info.demo);
      const next = demoRef.current ?? (await readVault());
      if (loadIdRef.current !== id) return;
      setVault(next);
      setError(null);
      setStatus("ready");
      setSelectedSlug((cur) => (cur && next.pages.some((p) => p.slug === cur) ? cur : null));
    } catch (err) {
      if (loadIdRef.current !== id) return;
      setError(err instanceof Error ? err.message : String(err));
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void loadVault(true);
  }, [loadVault]);

  useEffect(() => {
    const onFocus = () => {
      // Closing the folder picker focuses the window; that reload would race the vault being chosen (code review C4).
      if (choosingRef.current) return;
      void loadVault(false);
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [loadVault]);

  useEffect(() => {
    if (status === "error") errorHeadingRef.current?.focus();
  }, [status]);

  async function handleChooseVault() {
    const id = ++loadIdRef.current;
    choosingRef.current = true;
    try {
      const info = await chooseVault();
      if (loadIdRef.current !== id) return;
      setTestMode(info.test_mode);
      if (info.demo) return; // no folder was asked for, and the invented vault stays
      if (!info.path) {
        setVault(null);
        setError(null);
        setSelectedSlug(null);
        setStatus("no-vault");
        return;
      }
      setStatus("loading");
      const next = await readVault();
      if (loadIdRef.current !== id) return;
      setVault(next);
      setError(null);
      setSelectedSlug(null);
      setStatus("ready");
    } catch (err) {
      if (loadIdRef.current !== id) return;
      setError(err instanceof Error ? err.message : String(err));
      setStatus("error");
    } finally {
      choosingRef.current = false;
    }
  }

  const slugs = useMemo(() => new Set(vault?.pages.map((p) => p.slug) ?? []), [vault]);
  const titles = useMemo(() => new Map(vault?.graph.nodes.map((n) => [n.id, n.title]) ?? []), [vault]);
  const types = useMemo(() => new Map(vault?.graph.nodes.map((n) => [n.id, n.type as string]) ?? []), [vault]);
  const linkedFrom = useMemo(
    () => (vault && selectedSlug ? backlinks(vault.graph, selectedSlug) : []),
    [vault, selectedSlug],
  );
  const ready = status === "ready";
  // Focus mode belongs to the graph: an error card or an empty vault always comes with the top bar.
  const focusMode = focusWanted && ready && view === "graph";

  const selectedPage = useMemo(
    () => (vault && selectedSlug ? vault.pages.find((p) => p.slug === selectedSlug) ?? null : null),
    [vault, selectedSlug],
  );

  const selectedNode = useMemo(
    () => (vault && selectedSlug ? vault.graph.nodes.find((n) => n.id === selectedSlug) : undefined),
    [vault, selectedSlug],
  );

  const selectedClusterName = useMemo(() => {
    if (!vault || !selectedNode) return undefined;
    return vault.graph.clusters.find((c) => c.id === selectedNode.cluster)?.name;
  }, [vault, selectedNode]);

  if (bench) return <Suspense><GraphBench info={bench} /></Suspense>;

  return (
    <div className="app-shell">
      <header className="topbar" hidden={focusMode}>
        <span className="brand">
          <span className="brand-mark" aria-hidden="true" />
          Lantern
        </span>
        <nav className="topbar-nav" aria-label="Views">
          <button
            type="button"
            aria-label="Dashboard"
            aria-pressed={ready && view === "dashboard"}
            className={ready && view === "dashboard" ? "btn btn-active" : "btn"}
            onClick={() => setView("dashboard")}
          >
            Dashboard
          </button>
          <button
            type="button"
            aria-label="Graph"
            aria-pressed={ready && view === "graph"}
            className={ready && view === "graph" ? "btn btn-active" : "btn"}
            onClick={() => setView("graph")}
          >
            Graph
          </button>
        </nav>

        <SearchBox pages={vault?.pages ?? []} types={types} onSelect={setSelectedSlug} />

        <div className="topbar-spacer" />

        <div className="topbar-actions">
          <button
            type="button"
            className="btn"
            aria-label="Reload"
            onClick={() => void loadVault(false)}
          >
            Reload
          </button>
          <button
            type="button"
            className="btn"
            aria-label="Change vault"
            onClick={() => void handleChooseVault()}
          >
            Change vault
          </button>
          <button
            type="button"
            className="btn icon-btn"
            aria-label="Appearance"
            title="Appearance"
            aria-haspopup="dialog"
            onClick={() => setAppearanceOpen(true)}
          >
            <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        </div>
      </header>

      <AppearanceDialog open={appearanceOpen} onClose={() => setAppearanceOpen(false)} />

      <div className="workspace">
        <main className={view === "graph" && status === "ready" ? "main-view main-view-graph" : "main-view"}>
          {status === "loading" && (
            <div className="state-box" role="status">
              <p>Loading vault…</p>
              <div className="skeleton" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
            </div>
          )}

          {status === "no-vault" && (
            <div className="state-box">
              <h2>No vault chosen</h2>
              <p>Choose a Lantern vault folder to view its wiki and graph.</p>
              <button
                type="button"
                className="btn btn-active"
                onClick={() => void handleChooseVault()}
              >
                Choose vault
              </button>
            </div>
          )}

          {status === "error" && (
            <section className="state-box" aria-label="Vault error">
              <svg className="state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="7" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
              {/* Focused when shown, so keyboard focus isn't lost after a failed retry (code review C4). */}
              <h2 ref={errorHeadingRef} tabIndex={-1}>
                Couldn&apos;t read the vault
              </h2>
              <p className="error-text" role="alert">
                {plainError(error ?? "")}
              </p>
              <details className="error-detail">
                <summary>Details</summary>
                <code>{error}</code>
              </details>
              <div className="state-actions">
                <button type="button" className="btn btn-active" aria-label="Reload" onClick={() => void loadVault(true)}>
                  Reload
                </button>
                {/* Reload can't fix a wrong folder, so the way out is here too (docs/plans/phase-6.md, W5). */}
                <button type="button" className="btn" aria-label="Choose vault" onClick={() => void handleChooseVault()}>
                  Choose vault
                </button>
              </div>
            </section>
          )}

          {status === "ready" && vault && view === "dashboard" && (
            <Dashboard vault={vault} onSelectPage={setSelectedSlug} />
          )}

          {status === "ready" && vault && view === "graph" && (
            <GraphView
              graph={vault.graph}
              testMode={testMode}
              selectedSlug={selectedSlug}
              onSelectPage={setSelectedSlug}
              focusMode={focusMode}
              onFocusMode={setFocusMode}
            />
          )}
        </main>

        {status === "ready" && selectedPage && (
          <PagePanel
            page={selectedPage}
            node={selectedNode}
            clusterName={selectedClusterName}
            slugs={slugs}
            titles={titles}
            backlinks={linkedFrom}
            onSelectPage={setSelectedSlug}
            onClose={() => setSelectedSlug(null)}
          />
        )}
      </div>
    </div>
  );
}
