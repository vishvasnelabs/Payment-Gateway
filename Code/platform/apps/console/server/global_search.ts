/**
 * Global console search: pure matching/grouping helpers shared by the BFF and tests.
 *
 * Results are assembled from permission-scoped sources, then filtered here. Keep this
 * module free of I/O so matching stays predictable and testable.
 */

export interface SearchResult {
  id: string;
  title: string;
  subtitle: string;
  href: string;
}

export interface SearchSource {
  key: string;
  label: string;
  results: SearchResult[];
}

export interface SearchGroup {
  key: string;
  label: string;
  results: SearchResult[];
}

export interface SearchResponse {
  query: string;
  total: number;
  groups: SearchGroup[];
}

export function searchTokens(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

/** All query tokens must occur somewhere in the result's visible text/identifiers. */
export function matchesSearch(query: string, result: SearchResult): boolean {
  const tokens = searchTokens(query);
  if (tokens.length === 0) return false;
  const haystack = `${result.id} ${result.title} ${result.subtitle} ${result.href}`.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

export function groupSearchResults(query: string, sources: SearchSource[], perGroup = 5): SearchResponse {
  const groups: SearchGroup[] = [];
  let total = 0;
  for (const source of sources) {
    const matched = source.results.filter((r) => matchesSearch(query, r));
    if (matched.length === 0) continue;
    total += matched.length;
    groups.push({ key: source.key, label: source.label, results: matched.slice(0, perGroup) });
  }
  return { query, total, groups };
}
