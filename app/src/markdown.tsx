// Renders a wiki page safely (docs/plans/phase-5.md, "Security"): react-markdown builds React elements, never an
// HTML string, so raw HTML in a page shows as text. Links are filtered here; images show as their alt text.
import type { ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { decodeCitation, resolveLink, WIKILINK, type Citation } from "./wiki";

const WIKI = "lantern-wiki:";
const SAFE = /^(https?:\/\/|mailto:)/i; // "http:foo" isn't a web link (code review C6)

interface MdNode {
  type: string;
  value?: string;
  url?: string;
  children?: MdNode[];
}

/** Turns [[slug]] and [[slug|text]] in text nodes into links; code is a different node type, so it's left alone. */
function remarkWikilinks() {
  const walk = (node: MdNode) => {
    if (!node.children) return;
    node.children = node.children.flatMap((child): MdNode[] => {
      if (child.type === "link" || child.type === "linkReference") return [child]; // no links inside links
      if (child.type !== "text" || !child.value?.includes("[[")) {
        walk(child);
        return [child];
      }
      const out: MdNode[] = [];
      let last = 0;
      for (const m of child.value.matchAll(WIKILINK)) {
        if (m.index! > last) out.push({ type: "text", value: child.value.slice(last, m.index) });
        out.push({ type: "link", url: WIKI + m[1].trim(), children: [{ type: "text", value: (m[2] ?? m[1]).trim() }] });
        last = m.index! + m[0].length;
      }
      if (last < child.value.length) out.push({ type: "text", value: child.value.slice(last) });
      return out;
    });
  };
  return (tree: MdNode) => walk(tree);
}

export interface PageMarkdownProps {
  body: string;
  slugs: Set<string>;
  /** Page titles by slug: a bare [[slug]] shows its page's title (Phase 7). */
  titles?: Map<string, string>;
  onWikilink: (slug: string) => void;
  onCitation: (citation: Citation) => void;
  onExternal: (url: string) => void;
}

export function PageMarkdown({ body, slugs, titles, onWikilink, onCitation, onExternal }: PageMarkdownProps) {
  return (
    <Markdown
      remarkPlugins={[remarkGfm, remarkWikilinks]}
      // Keep every URL as written: the <a> renderer below decides what may become a link.
      urlTransform={(url) => url}
      components={{
        img: ({ alt }) => <span className="image-alt">{alt ? `[image: ${alt}]` : "[image]"}</span>,
        a: ({ href = "", children }) => renderLink(href, children),
      }}
    >
      {body}
    </Markdown>
  );

  function renderLink(href: string, children: ReactNode) {
    if (href.startsWith(WIKI)) {
      const found = resolveLink(href.slice(WIKI.length), slugs);
      if (!found) return <span className="broken-link">{children}</span>;
      const text = Array.isArray(children) && children.length === 1 ? children[0] : children;
      const bare = typeof text === "string" && text.trim() === href.slice(WIKI.length).trim(); // [[slug]], no alias
      return (
        <button type="button" className="wikilink" aria-label={`Open page ${found.slug}`} onClick={() => onWikilink(found.slug)}>
          {bare ? (titles?.get(found.slug) ?? children) : children}
        </button>
      );
    }
    if (href.startsWith("#")) return <a href={href}>{children}</a>; // footnote back-and-forth within the page
    const citation = decodeCitation(href);
    if (citation) {
      return (
        <button type="button" className="citation" aria-label={`Show source ${citation.path}`} onClick={() => onCitation(citation)}>
          {children}
        </button>
      );
    }
    if (SAFE.test(href.trim())) {
      // A button, not <a href>: a middle-click or the context menu can't open it past openUrl (code review C6).
      return (
        <button type="button" className="external-link" aria-label={`Open link ${href}`} title={href} onClick={() => onExternal(href)}>
          {children}
        </button>
      );
    }
    return <span className="unsafe-link">{children}</span>; // javascript:, data:, file: … stay text
  }
}
