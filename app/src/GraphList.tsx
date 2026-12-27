// The same pages as the graph, as a table: every fact the picture shows, readable and sortable.
import { useMemo, useState } from "react";
import { createdOf } from "./graph/data";
import { dayName } from "./GraphTimeline";
import type { GraphNode } from "./vault";

const COLUMNS = ["Title", "Type", "Group", "Cluster", "Links in", "Links out", "Created"] as const;
type Column = (typeof COLUMNS)[number];
const NUMERIC = new Set<Column>(["Links in", "Links out"]);

interface Props {
  nodes: GraphNode[];
  clusterNames: Map<number, string>;
  selectedSlug: string | null;
  onSelectPage: (slug: string) => void;
}

export function GraphList({ nodes, clusterNames, selectedSlug, onSelectPage }: Props) {
  const [sort, setSort] = useState<{ by: Column; down: boolean }>({ by: "Title", down: false });

  const rows = useMemo(() => {
    const cluster = (n: GraphNode) => clusterNames.get(n.cluster) ?? `Cluster ${n.cluster}`;
    const value: Record<Column, (n: GraphNode) => string | number> = {
      Title: (n) => n.title, Type: (n) => n.type, Group: (n) => n.group, Cluster: cluster,
      "Links in": (n) => n.links_in, "Links out": (n) => n.links_out, Created: createdOf,
    };
    const compare = (a: string | number, b: string | number) =>
      typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b));
    return nodes
      .map((n) => ({ n, cells: COLUMNS.map((c) => value[c](n)), key: value[sort.by](n) }))
      .sort((a, b) => (sort.down ? -1 : 1) * compare(a.key, b.key) || a.n.title.localeCompare(b.n.title) || a.n.id.localeCompare(b.n.id));
  }, [nodes, clusterNames, sort]);

  return (
    <div className="graph-list">
      <table aria-label="Pages in the graph">
        <thead>
          <tr>
            {COLUMNS.map((c) => (
              <th key={c} scope="col" aria-sort={sort.by === c ? (sort.down ? "descending" : "ascending") : "none"}>
                <button
                  type="button"
                  // Numbers and dates are most useful from the top down, names from A.
                  onClick={() => setSort((s) => ({ by: c, down: s.by === c ? !s.down : NUMERIC.has(c) || c === "Created" }))}
                >
                  {c}
                  <span aria-hidden="true">{sort.by === c ? (sort.down ? " ↓" : " ↑") : ""}</span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ n, cells }) => (
            <tr key={n.id} className={n.id === selectedSlug ? "list-row-selected" : undefined}>
              <th scope="row">
                <button
                  type="button"
                  className="pages-row-btn"
                  aria-current={n.id === selectedSlug ? "page" : undefined}
                  onClick={() => onSelectPage(n.id)}
                >
                  {n.title}
                </button>
              </th>
              {cells.slice(1).map((v, i) => (
                <td key={COLUMNS[i + 1]}>{COLUMNS[i + 1] === "Created" ? dayName(String(v)) : v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
