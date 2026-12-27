// Typed calls to the Rust commands (src-tauri/src/lib.rs). The frontend never touches files itself.
import { invoke } from "@tauri-apps/api/core";

export interface GraphNode {
  id: string;
  title: string;
  type: "topic" | "project" | "person" | "decision" | "source-summary";
  group: string;
  cluster: number;
  links_in: number;
  links_out: number;
  sources: string[];
  /** Missing in graphs built before Phase 9. */
  created?: string;
  updated: string;
}

export interface GraphLink {
  source: string;
  target: string;
  weight: number;
}

export interface Graph {
  version: number;
  nodes: GraphNode[];
  links: GraphLink[];
  clusters: { id: number; name: string; size: number }[];
  groups: { name: string; size: number }[];
}

export interface Page {
  slug: string;
  text: string;
}

export interface Vault {
  graph: Graph;
  pages: Page[];
  rawFiles: string[];
}

export interface Source {
  kind: "text" | "extracted" | "none";
  text: string;
  has_original: boolean;
}

export interface VaultInfo {
  path: string | null;
  test_mode: boolean;
  /** --theme / --mode launch flags, for this run only (Phase 7). */
  theme?: string | null;
  mode?: string | null;
  /** --graph-style / --quality launch flags, for this run only (Phase 9). */
  graph_style?: string | null;
  quality?: string | null;
  /** --graph-bench: the speed page instead of the app (Phase 10). Test mode only. */
  graph_bench?: boolean;
  /** --demo 1500 or 1500,120: invented pages instead of a vault (Phase 11). Always test mode. */
  demo?: string | null;
}

export const vaultPath = () => invoke<VaultInfo>("vault_path");
export const chooseVault = () => invoke<VaultInfo>("choose_vault");
export const readSource = (path: string) => invoke<Source>("read_source", { path });
export const openOriginal = (path: string) => invoke<void>("open_original", { path });
export const openUrl = (url: string) => invoke<void>("open_url", { url });

/** One line in lantern.log: which style and preset ran, and anything that failed to draw. Never page content. */
export const logLine = (text: string) => void invoke<void>("log_line", { text }).catch(() => {});

export async function readVault(): Promise<Vault> {
  const data = await invoke<{ graph: string; pages: Page[]; raw_files: string[] }>("read_vault");
  return { graph: JSON.parse(data.graph) as Graph, pages: data.pages, rawFiles: data.raw_files };
}
