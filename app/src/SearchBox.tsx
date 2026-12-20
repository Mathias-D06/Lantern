import { useEffect, useMemo, useRef, useState } from "react";
import { search } from "./search";
import type { Page } from "./vault";

export interface SearchBoxProps {
  pages: Page[];
  /** Page type by slug, shown beside each result. */
  types?: Map<string, string>;
  onSelect: (slug: string) => void;
}

export function SearchBox({ pages, types, onSelect }: SearchBoxProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const hits = useMemo(() => search(pages, query, 20), [pages, query]);
  const showResults = open && query.trim().length > 0;

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  function choose(slug: string) {
    onSelect(slug);
    setOpen(false);
  }

  return (
    <div className="search-box" ref={rootRef}>
      <input
        type="search"
        className="search-input"
        aria-label="Search"
        placeholder="Search pages…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => {
          if (query.trim().length > 0) setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && hits.length > 0) {
            e.preventDefault();
            choose(hits[0].slug);
          } else if (e.key === "Escape") {
            e.preventDefault();
            setQuery("");
            setOpen(false);
          }
        }}
      />
      {showResults && (
        <div role="listbox" aria-label="Search results" className="search-results">
          {hits.length === 0 ? (
            <div className="search-empty">No matching pages</div>
          ) : (
            hits.map((hit) => (
              <button
                key={hit.slug}
                type="button"
                className="search-result-btn"
                aria-label={hit.title}
                onClick={() => choose(hit.slug)}
              >
                <span>
                  <span className="search-result-title">{hit.title}</span>
                  {types?.get(hit.slug) && <span className="search-result-type">{types.get(hit.slug)}</span>}
                </span>
                {hit.snippet && <span className="search-result-snippet">{hit.snippet}</span>}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
