// In-memory search over titles and page text (docs/plans/phase-5.md, V8): 3 per title match, 1 per body match.
import type { Page } from "./vault";
import { pageBody, pageTitle } from "./wiki";

export interface Hit {
  slug: string;
  title: string;
  score: number;
  /** The first body line holding a search word, as plain text, for the results list (Phase 7). */
  snippet: string;
}

const plain = (line: string) =>
  line
    .replace(/\[\^[^\]]*\]/g, "") // footnote marks
    .replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, (_, slug: string, text: string) => text || slug)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^[#>*\-\d.\s|]+/, "")
    .replace(/[*_`|]/g, "")
    .trim();

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export function search(pages: Page[], query: string, limit = 20): Hit[] {
  const terms = new Set(words(query));
  if (!terms.size) return [];
  const hits: Hit[] = [];
  for (const page of pages) {
    const title = pageTitle(page);
    const count = (text: string) => words(text).filter((w) => terms.has(w)).length;
    const body = pageBody(page.text);
    const score = 3 * count(title) + count(body);
    if (score > 0) {
      const lines = body.split("\n").filter((l) => !/^\s*#/.test(l) && !/^\[\^/.test(l.trim()) && count(l) > 0);
      const line = lines.find((l) => !/^(See also|- \[\[)/.test(l.trim())) ?? lines[0]; // prose before link lists
      hits.push({ slug: page.slug, title, score, snippet: line ? plain(line) : "" });
    }
  }
  return hits.sort((a, b) => b.score - a.score || a.slug.localeCompare(b.slug)).slice(0, limit);
}
