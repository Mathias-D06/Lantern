import { useMemo } from "react";
import type { GraphNode, Vault } from "./vault";
import { localDate, stats, todayPicks } from "./wiki";

const TYPE_ORDER = ["project", "topic", "decision", "person", "source-summary"];
const PALETTE_SIZE = 8;

function dotClass(kind: "palette" | "group", index: number): string {
  const idx = ((index % PALETTE_SIZE) + PALETTE_SIZE) % PALETTE_SIZE;
  return `colour-dot ${kind}-${idx}`;
}

function PageButton({ node, onSelectPage }: { node: GraphNode; onSelectPage: (slug: string) => void }) {
  return (
    <button type="button" className="recent-btn" aria-label={node.title} onClick={() => onSelectPage(node.id)}>
      <span>{node.title}</span>
      <span className="recent-meta">{node.updated ? `${node.type} · ${node.updated}` : node.type}</span>
    </button>
  );
}

export interface DashboardProps {
  vault: Vault;
  onSelectPage: (slug: string) => void;
}

export function Dashboard({ vault, onSelectPage }: DashboardProps) {
  const s = useMemo(() => stats(vault), [vault]);
  // Recomputed whenever the vault is re-read (focus, Reload), so the picks change after midnight.
  const today = useMemo(() => todayPicks(vault.graph, localDate()), [vault]);

  const types = useMemo(() => {
    const keys = Object.keys(s.byType);
    return keys.sort((a, b) => {
      const ia = TYPE_ORDER.indexOf(a);
      const ib = TYPE_ORDER.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });
  }, [s.byType]);

  const sortedGroups = useMemo(
    () => [...s.groups].sort((a, b) => a.name.localeCompare(b.name)),
    [s.groups],
  );

  return (
    <div className="dashboard">
      <h1 className="dashboard-heading">Dashboard</h1>

      <section className="dash-card dash-card-wide dash-card-today" aria-label="Today">
        <h3>Today</h3>
        {today.length === 0 ? (
          <p className="dash-empty">Nothing to resurface yet.</p>
        ) : (
          <ul className="recent-list">
            {today.map((node) => (
              <li key={node.id} className="recent-row">
                <PageButton node={node} onSelectPage={onSelectPage} />
              </li>
            ))}
          </ul>
        )}
      </section>

        <section className="dash-card" aria-label="Pages by type">
          <h3>Pages by type</h3>
          <ul className="stat-list">
            {types.map((type) => (
              <li key={type} className="stat-row">
                <span className="stat-label">{type}</span>
                <span className="stat-value">{s.byType[type]}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="dash-card" aria-label="Raw files">
          <h3>Raw files</h3>
          <ul className="stat-list">
            <li className="stat-row">
              <span className="stat-label">Raw files</span>
              <span className="stat-value">{s.rawFiles}</span>
            </li>
            <li className="stat-row">
              <span className="stat-label">Without summary</span>
              <span className="stat-value">{s.unsummarised}</span>
            </li>
          </ul>
        </section>

        <section className="dash-card" aria-label="Clusters">
          <h3>Clusters</h3>
          <ul className="stat-list">
            {s.clusters.map((cluster) => (
              <li key={cluster.id} className="stat-row">
                <span className="stat-label">
                  <span className={dotClass("palette", cluster.id)} aria-hidden="true" />
                  {cluster.name}
                </span>
                <span className="stat-value">{cluster.size}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="dash-card" aria-label="Groups">
          <h3>Groups</h3>
          <ul className="stat-list">
            {sortedGroups.map((group, idx) => (
              <li key={group.name} className="stat-row">
                <span className="stat-label">
                  <span className={dotClass("group", idx)} aria-hidden="true" />
                  {group.name}
                </span>
                <span className="stat-value">{group.size}</span>
              </li>
            ))}
          </ul>
        </section>

      <section className="dash-card dash-card-full" aria-label="Recently updated">
        <h3>Recently updated</h3>
        <ul className="recent-list">
          {s.recent.map((node) => (
            <li key={node.id} className="recent-row">
              <PageButton node={node} onSelectPage={onSelectPage} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
