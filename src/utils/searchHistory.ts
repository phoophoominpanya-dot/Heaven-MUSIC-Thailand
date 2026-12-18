export interface SearchHistoryItem {
  query: string;
  updatedAt: number;
}

export const MAX_SEARCH_HISTORY_ITEMS = 20;

export function addSearchQuery(
  history: SearchHistoryItem[],
  query: string,
  now = Date.now(),
  maxItems = MAX_SEARCH_HISTORY_ITEMS
): SearchHistoryItem[] {
  const clean = query.trim();
  if (!clean) return history;
  const lower = clean.toLowerCase();
  const filtered = history.filter((item) => item.query.trim().toLowerCase() !== lower);
  return [{ query: clean, updatedAt: now }, ...filtered].slice(0, maxItems);
}

export function removeSearchQuery(history: SearchHistoryItem[], query: string): SearchHistoryItem[] {
  const lower = query.trim().toLowerCase();
  return history.filter((item) => item.query.trim().toLowerCase() !== lower);
}

export function mergeSearchHistories(
  local: SearchHistoryItem[],
  remote: SearchHistoryItem[],
  maxItems = MAX_SEARCH_HISTORY_ITEMS
): SearchHistoryItem[] {
  const byKey = new Map<string, SearchHistoryItem>();
  for (const item of [...local, ...remote]) {
    const clean = item.query.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    const existing = byKey.get(key);
    if (!existing || item.updatedAt > existing.updatedAt) {
      byKey.set(key, { query: clean, updatedAt: item.updatedAt || 0 });
    }
  }
  return Array.from(byKey.values())
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, maxItems);
}
