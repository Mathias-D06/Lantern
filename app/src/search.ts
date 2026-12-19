// In-memory search over titles and page text (docs/plans/phase-5.md, V8): 3 per title match, 1 per body match.
import type { Page } from "./vault";
import { pageBody, pageTitle } from "./wiki";

export interface Hit {
  slug: string;
  title: string;
  score: number;
}

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export function search(pages: Page[], query: string, limit = 20): Hit[] {
  const terms = new Set(words(query));
  if (!terms.size) return [];
  const hits: Hit[] = [];
  for (const page of pages) {
    const title = pageTitle(page);
    const count = (text: string) => words(text).filter((w) => terms.has(w)).length;
    const score = 3 * count(title) + count(pageBody(page.text));
    if (score > 0) hits.push({ slug: page.slug, title, score });
  }
  return hits.sort((a, b) => b.score - a.score || a.slug.localeCompare(b.slug)).slice(0, limit);
}
