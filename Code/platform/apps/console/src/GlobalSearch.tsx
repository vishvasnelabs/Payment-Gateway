import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { getJson } from "./api.js";

export interface SearchPage {
  to: string;
  label: string;
  group: string;
}

interface SearchResult {
  id: string;
  title: string;
  subtitle: string;
  href: string;
}

interface SearchGroup {
  key: string;
  label: string;
  results: SearchResult[];
}

interface SearchApiResponse {
  source?: string;
  query: string;
  total?: number;
  groups: SearchGroup[];
}

interface DisplayItem extends SearchResult {
  group: string;
  resultId: string;
}

interface DisplayGroup {
  key: string;
  label: string;
  results: DisplayItem[];
}

function tokens(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function pageMatches(query: string, page: SearchPage): boolean {
  const list = tokens(query);
  if (!list.length) return false;
  const hay = `${page.label} ${page.group} ${page.to}`.toLowerCase();
  return list.every((t) => hay.includes(t));
}

/**
 * Global topbar search. Searches navigation pages locally and tenant records via
 * /api/search (payments, links, refunds, UPI IDs, profiles, keys, webhooks), then
 * shows one grouped, keyboard-navigable list.
 */
export function GlobalSearch({ pages }: { pages: SearchPage[] }) {
  const navigate = useNavigate();
  const location = useLocation();
  const rootRef = useRef<HTMLFormElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const seqRef = useRef(0);
  const [query, setQuery] = useState("");
  const [remote, setRemote] = useState<SearchApiResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const trimmed = query.trim();

  useEffect(() => {
    setOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  useEffect(() => {
    const q = query.trim();
    const seq = ++seqRef.current;
    if (!q) {
      setRemote(null);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    const timer = window.setTimeout(() => {
      getJson<SearchApiResponse>(`/api/search?q=${encodeURIComponent(q)}`)
        .then((body) => {
          if (seq !== seqRef.current) return;
          setRemote(body);
          setLoading(false);
        })
        .catch((e: Error) => {
          if (seq !== seqRef.current) return;
          setRemote(null);
          setError(e.message || "Search is unavailable.");
          setLoading(false);
        });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query]);

  const displayGroups = useMemo<DisplayGroup[]>(() => {
    if (!trimmed) return [];
    const pageHits = pages
      .filter((p) => pageMatches(trimmed, p))
      .slice(0, 6)
      .map((p) => ({
        id: `page:${p.to}:${p.label}`, title: p.label, subtitle: p.group,
        href: p.to, group: "Pages", resultId: `page:${p.to}:${p.label}`,
      }));
    const groups: DisplayGroup[] = [];
    if (pageHits.length) groups.push({ key: "pages", label: "Pages", results: pageHits });
    for (const group of remote?.groups ?? []) {
      if (!group.results.length) continue;
      groups.push({
        key: group.key,
        label: group.label,
        results: group.results.map((r) => ({
          ...r, group: group.label, resultId: r.id,
        })),
      });
    }
    return groups;
  }, [pages, remote, trimmed]);

  const flat = useMemo(() => displayGroups.flatMap((g) => g.results), [displayGroups]);
  const activeIndex = flat.length ? Math.min(active, flat.length - 1) : -1;

  useEffect(() => {
    setActive(0);
  }, [remote, trimmed]);

  const choose = (item: DisplayItem | undefined) => {
    if (!item) return;
    setOpen(false);
    setQuery("");
    navigate(item.href);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      if (!flat.length) return;
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % flat.length);
    } else if (e.key === "ArrowUp") {
      if (!flat.length) return;
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i - 1 + flat.length) % flat.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (flat.length) {
        choose(flat[Math.max(0, activeIndex)]);
      } else {
        setOpen(true);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const showPanel = open && Boolean(trimmed);
  const optionId = (index: number) => `global-search-option-${index}`;

  let runningIndex = -1;

  return (
    <form
      ref={rootRef}
      className="top-search global-search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (!trimmed) { inputRef.current?.focus(); return; }
        if (flat.length) choose(flat[Math.max(0, activeIndex)]);
        else setOpen(true);
      }}
    >
      <button
        type="submit"
        className="top-search-submit"
        aria-label="Submit search"
        title="Search Nelabs"
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
        </svg>
      </button>
      <input
        ref={inputRef}
        type="search"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => { if (trimmed) setOpen(true); }}
        onKeyDown={onKeyDown}
        placeholder="Search payments, links, refunds, more…"
        aria-label="Search Nelabs"
        autoComplete="off"
        role="combobox"
        aria-expanded={showPanel}
        aria-controls="global-search-results"
        aria-autocomplete="list"
        aria-activedescendant={showPanel && activeIndex >= 0 ? optionId(activeIndex) : undefined}
      />
      {query && (
        <button
          type="button"
          className="top-search-clear"
          aria-label="Clear search"
          onClick={() => { setQuery(""); setRemote(null); setOpen(false); inputRef.current?.focus(); }}
        >
          ×
        </button>
      )}
      {showPanel && (
        <div className="global-search-panel" id="global-search-results" role="listbox" aria-label="Search results">
          {displayGroups.map((group) => (
            <div key={group.key} className="global-search-group" role="group" aria-label={group.label}>
              <div className="global-search-group-label">{group.label}</div>
              {group.results.map((item) => {
                runningIndex += 1;
                const index = runningIndex;
                const selected = index === activeIndex;
                return (
                  <button
                    key={`${group.key}:${item.resultId}`}
                    type="button"
                    role="option"
                    id={optionId(index)}
                    aria-selected={selected}
                    className={`global-search-item${selected ? " is-active" : ""}`}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => choose(item)}
                  >
                    <span className="global-search-item-title">{item.title}</span>
                    <span className="global-search-item-sub">{item.subtitle}</span>
                  </button>
                );
              })}
            </div>
          ))}
          {loading && flat.length === 0 && (
            <p className="global-search-state" role="status">Searching…</p>
          )}
          {!loading && error && (
            <p className="global-search-state" role="status">
              Records could not be searched right now{displayGroups.length ? " — showing page matches." : "."}
            </p>
          )}
          {!loading && !error && flat.length === 0 && (
            <p className="global-search-state" role="status">No matches for “{trimmed}”.</p>
          )}
          {flat.length > 0 && (
            <p className="global-search-hint">↑ ↓ to move · Enter to open · Esc to close</p>
          )}
        </div>
      )}
    </form>
  );
}
