import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dashboard } from "./Dashboard";
import { GraphView } from "./GraphView";
import { PagePanel } from "./PagePanel";
import { SearchBox } from "./SearchBox";
import { chooseVault, readVault, vaultPath, type Vault } from "./vault";

type View = "dashboard" | "graph";
type Status = "loading" | "no-vault" | "ready" | "error";

export default function App() {
  const [status, setStatus] = useState<Status>("loading");
  const [vault, setVault] = useState<Vault | null>(null);
  const [testMode, setTestMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("dashboard");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const loadIdRef = useRef(0);
  const choosingRef = useRef(false);
  const errorHeadingRef = useRef<HTMLHeadingElement>(null);

  const loadVault = useCallback(async (showLoading: boolean) => {
    const id = ++loadIdRef.current;
    if (showLoading) setStatus("loading");
    try {
      const info = await vaultPath();
      if (loadIdRef.current !== id) return;
      setTestMode(info.test_mode);
      if (!info.path) {
        setVault(null);
        setError(null);
        setSelectedSlug(null);
        setStatus("no-vault");
        return;
      }
      const next = await readVault();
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

  return (
    <div className="app-shell">
      <header className="topbar">
        <span className="brand">Lantern</span>
        <nav className="topbar-nav" aria-label="Views">
          <button
            type="button"
            aria-label="Dashboard"
            aria-pressed={view === "dashboard"}
            className={view === "dashboard" ? "btn btn-active" : "btn"}
            onClick={() => setView("dashboard")}
          >
            Dashboard
          </button>
          <button
            type="button"
            aria-label="Graph"
            aria-pressed={view === "graph"}
            className={view === "graph" ? "btn btn-active" : "btn"}
            onClick={() => setView("graph")}
          >
            Graph
          </button>
        </nav>

        <SearchBox pages={vault?.pages ?? []} onSelect={setSelectedSlug} />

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
        </div>
      </header>

      <div className="workspace">
        <main className={view === "graph" && status === "ready" ? "main-view main-view-graph" : "main-view"}>
          {status === "loading" && (
            <div className="state-box" role="status">
              <p>Loading vault…</p>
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
              {/* Focused when shown, so keyboard focus isn't lost after a failed retry (code review C4). */}
              <h2 ref={errorHeadingRef} tabIndex={-1}>
                Couldn&apos;t read the vault
              </h2>
              <p className="error-text" role="alert">
                {error}
              </p>
              <div className="state-actions">
                <button type="button" className="btn" aria-label="Reload" onClick={() => void loadVault(true)}>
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
            />
          )}
        </main>

        {status === "ready" && selectedPage && (
          <PagePanel
            page={selectedPage}
            node={selectedNode}
            clusterName={selectedClusterName}
            slugs={slugs}
            onSelectPage={setSelectedSlug}
            onClose={() => setSelectedSlug(null)}
          />
        )}
      </div>
    </div>
  );
}
