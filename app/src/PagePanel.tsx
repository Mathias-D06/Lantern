import { useEffect, useMemo, useRef, useState } from "react";
import { PageMarkdown } from "./markdown";
import { openOriginal, openUrl, readSource, type GraphNode, type Page, type Source } from "./vault";
import { citedLines, pageBody, pageTitle, SPECIAL, type Citation } from "./wiki";

function stripLeadingTitle(body: string): string {
  return body.replace(/^\s*# +[^\n]+\n?/, "");
}

function formatCitationHeading(citation: Citation): string {
  if (citation.page !== undefined) return `${citation.path} (page ${citation.page})`;
  if (citation.seconds !== undefined) return `${citation.path} (${citation.seconds}s)`;
  return citation.path;
}

export interface PagePanelProps {
  page: Page;
  node: GraphNode | undefined;
  clusterName: string | undefined;
  slugs: Set<string>;
  titles?: Map<string, string>;
  /** Pages whose links point here, from the graph (Phase 7, "Linked from"). */
  backlinks?: GraphNode[];
  onSelectPage: (slug: string) => void;
  onClose: () => void;
}

export function PagePanel({
  page,
  node,
  clusterName,
  slugs,
  titles,
  backlinks = [],
  onSelectPage,
  onClose,
}: PagePanelProps) {
  const [citation, setCitation] = useState<Citation | null>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [sourceLoading, setSourceLoading] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const reqIdRef = useRef(0);
  const markRef = useRef<HTMLElement>(null);

  const title = useMemo(() => pageTitle(page), [page]);
  const body = useMemo(() => stripLeadingTitle(pageBody(page.text)), [page.text]);
  const pageType = node?.type ?? (SPECIAL.has(page.slug) ? "special" : "page");

  useEffect(() => {
    reqIdRef.current += 1;
    setCitation(null);
    setSource(null);
    setSourceLoading(false);
    setSourceError(null);
  }, [page.slug]);

  const sourceLines = useMemo(() => {
    if (!source || source.kind === "none") return null;
    // An extracted file's header (extractor, sha256 …) isn't source text, so it's hidden; a raw note is shown
    // exactly as it is, header included, since that's the original (code review C8).
    const raw = source.text.replace(/\r\n/g, "\n");
    const text = source.kind === "extracted" ? pageBody(raw).replace(/^\n+/, "") : raw;
    return {
      lines: text.split("\n"),
      range: citation ? citedLines(text, citation) : null,
    };
  }, [source, citation]);

  useEffect(() => {
    markRef.current?.scrollIntoView?.({ block: "center" });
  }, [sourceLines]);

  async function handleCitation(next: Citation) {
    const id = ++reqIdRef.current;
    setCitation(next);
    setSource(null);
    setSourceError(null);
    setSourceLoading(true);
    try {
      const loaded = await readSource(next.path);
      if (reqIdRef.current !== id) return;
      setSource(loaded);
      setSourceLoading(false);
    } catch (err) {
      if (reqIdRef.current !== id) return;
      setSourceError(err instanceof Error ? err.message : String(err));
      setSourceLoading(false);
    }
  }

  function closeSource() {
    reqIdRef.current += 1;
    setCitation(null);
    setSource(null);
    setSourceLoading(false);
    setSourceError(null);
  }

  const canOpenOriginal = Boolean(source?.has_original && citation);

  return (
    <aside className="page-panel" aria-label={title}>
      <header className="page-panel-header">
        <div className="page-panel-heading">
          <h2 className="page-panel-title">{title}</h2>
          <div className="page-panel-meta">
            <span>{pageType}</span>
            {node && (
              <>
                <span>·</span>
                <span>cluster: {clusterName ?? node.cluster}</span>
                <span>·</span>
                <span>group: {node.group}</span>
              </>
            )}
          </div>
        </div>
        <button type="button" className="btn" aria-label="Close page" onClick={onClose}>
          Close page
        </button>
      </header>

      <div className="page-panel-scroll">
        <article className="page-body">
          <PageMarkdown
            body={body}
            slugs={slugs}
            titles={titles}
            onWikilink={onSelectPage}
            onCitation={(c) => void handleCitation(c)}
            onExternal={(url) => void openUrl(url)}
          />
        </article>

        <section className="backlinks" aria-label="Linked from">
          <h3 className="section-title">Linked from</h3>
          {backlinks.length === 0 ? (
            <p className="dash-empty">No pages link here yet.</p>
          ) : (
            <ul className="backlink-list">
              {backlinks.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    className="btn backlink-btn"
                    aria-label={`Linked from ${n.title}`}
                    onClick={() => onSelectPage(n.id)}
                  >
                    {n.title}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {citation && (
          <section className="source-panel" aria-label="Source">
            <div className="source-header">
              <h3 className="source-title">{formatCitationHeading(citation)}</h3>
              <div className="source-actions">
                {canOpenOriginal ? (
                  <button
                    type="button"
                    className="btn"
                    aria-label="Open original"
                    onClick={() => void openOriginal(citation.path)}
                  >
                    Open original
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-disabled"
                    aria-label="Open original"
                    aria-disabled="true"
                    title="Original file is not in this vault"
                    onClick={(e) => e.preventDefault()}
                  >
                    Open original
                  </button>
                )}
                <button
                  type="button"
                  className="btn"
                  aria-label="Close source"
                  onClick={closeSource}
                >
                  Close source
                </button>
              </div>
            </div>

            {sourceLoading && <p className="source-status">Loading source…</p>}
            {sourceError && (
              <p className="source-error" role="alert">
                {sourceError}
              </p>
            )}
            {!sourceLoading && !sourceError && source?.kind === "none" && (
              <p className="source-status">No text for this file</p>
            )}
            {!sourceLoading && !sourceError && sourceLines && (
              <pre className="source-pre">
                {sourceLines.lines.map((line, i) => {
                  const range = sourceLines.range;
                  const marked = range !== null && i >= range[0] && i <= range[1];
                  const isFirstMark = range !== null && i === range[0];
                  const text = line === "" ? " " : line;
                  if (marked) {
                    return (
                      <mark
                        key={i}
                        ref={isFirstMark ? markRef : undefined}
                        className="source-line source-line-marked"
                      >
                        {text}
                        {"\n"}
                      </mark>
                    );
                  }
                  return (
                    <span key={i} className="source-line">
                      {text}
                      {"\n"}
                    </span>
                  );
                })}
              </pre>
            )}
          </section>
        )}
      </div>
    </aside>
  );
}
