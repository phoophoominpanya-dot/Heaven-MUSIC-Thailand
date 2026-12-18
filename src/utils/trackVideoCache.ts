import type { TrackItem } from '../types/music';

const TRACK_VIDEO_MAP_KEY = 'heaven_track_video_map_v1';
const BLOCKED_VIDEOS_KEY = 'heaven_blocked_video_ids_v1';
const MAX_MAP_ENTRIES = 500;
const ENTRY_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const BLOCKED_TTL_MS = 24 * 60 * 60 * 1000;

export interface CachedTrackVideoEntry {
  videoId: string;
  fallbackVideoIds?: string[];
  preferEmbed?: boolean;
  resolvedFrom?: string;
  duration?: number;
  verifiedAt: number;
}

interface StoredTrackVideoMap {
  entries: Record<string, CachedTrackVideoEntry>;
}

let memoryMap: Record<string, CachedTrackVideoEntry> | null = null;
let memoryBlocked: Record<string, number> | null = null;

function normalizeMetaPart(text?: string | null): string {
  return (text || '')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getMetaCacheKey(track: Pick<TrackItem, 'artist' | 'title'>): string {
  const a = normalizeMetaPart(track.artist);
  const t = normalizeMetaPart(track.title);
  return a && t ? `meta::${a}::${t}` : '';
}

function loadMap(): Record<string, CachedTrackVideoEntry> {
  if (memoryMap) return memoryMap;
  try {
    const raw = localStorage.getItem(TRACK_VIDEO_MAP_KEY);
    if (!raw) {
      memoryMap = {};
      return memoryMap;
    }
    const parsed = JSON.parse(raw) as StoredTrackVideoMap;
    memoryMap = parsed && typeof parsed.entries === 'object' && parsed.entries ? parsed.entries : {};
  } catch {
    memoryMap = {};
  }
  return memoryMap;
}

function saveMap(map: Record<string, CachedTrackVideoEntry>): void {
  memoryMap = map;
  try {
    const keys = Object.keys(map);
    if (keys.length > MAX_MAP_ENTRIES) {
      keys
        .sort((a, b) => (map[a]?.verifiedAt || 0) - (map[b]?.verifiedAt || 0))
        .slice(0, keys.length - MAX_MAP_ENTRIES)
        .forEach((k) => delete map[k]);
    }
    localStorage.setItem(TRACK_VIDEO_MAP_KEY, JSON.stringify({ entries: map }));
  } catch {
    // ignore storage quota errors
  }
}

function loadBlocked(): Record<string, number> {
  if (memoryBlocked) return memoryBlocked;
  try {
    const raw = localStorage.getItem(BLOCKED_VIDEOS_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    memoryBlocked = parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    memoryBlocked = {};
  }
  return memoryBlocked;
}

function saveBlocked(blocked: Record<string, number>): void {
  memoryBlocked = blocked;
  try {
    const now = Date.now();
    for (const k of Object.keys(blocked)) {
      if (now - (blocked[k] || 0) > BLOCKED_TTL_MS) {
        delete blocked[k];
      }
    }
    localStorage.setItem(BLOCKED_VIDEOS_KEY, JSON.stringify(blocked));
  } catch {
    // ignore
  }
}

export function isVideoIdBlocked(videoId?: string | null): boolean {
  if (!videoId) return false;
  const blocked = loadBlocked();
  const ts = blocked[videoId];
  if (!ts) return false;
  if (Date.now() - ts > BLOCKED_TTL_MS) {
    delete blocked[videoId];
    saveBlocked(blocked);
    return false;
  }
  return true;
}

export function markVideoIdBlocked(videoId?: string | null): void {
  if (!videoId) return;
  const blocked = loadBlocked();
  blocked[videoId] = Date.now();
  saveBlocked(blocked);

  const map = loadMap();
  let changed = false;
  for (const key of Object.keys(map)) {
    const entry = map[key];
    if (!entry) continue;
    if (entry.videoId === videoId) {
      const remaining = (entry.fallbackVideoIds || []).filter((v) => v && v !== videoId && !isVideoIdBlocked(v));
      if (remaining.length > 0) {
        map[key] = {
          ...entry,
          videoId: remaining[0],
          fallbackVideoIds: remaining.slice(1),
        };
      } else {
        delete map[key];
      }
      changed = true;
    } else if (entry.fallbackVideoIds?.includes(videoId)) {
      map[key] = {
        ...entry,
        fallbackVideoIds: entry.fallbackVideoIds.filter((v) => v !== videoId),
      };
      changed = true;
    }
  }
  if (changed) saveMap(map);
}

export function getCachedTrackVideo(track: Pick<TrackItem, 'id' | 'artist' | 'title' | 'videoId'>): CachedTrackVideoEntry | null {
  const map = loadMap();
  const now = Date.now();
  const keys = [track.id, getMetaCacheKey(track)].filter(Boolean);

  for (const key of keys) {
    const entry = map[key];
    if (!entry) continue;
    if (now - entry.verifiedAt > ENTRY_TTL_MS) {
      delete map[key];
      saveMap(map);
      continue;
    }
    if (!isVideoIdBlocked(entry.videoId)) {
      return entry;
    }
  }
  return null;
}

export function setCachedTrackVideo(
  track: Pick<TrackItem, 'id' | 'artist' | 'title'>,
  entry: Omit<CachedTrackVideoEntry, 'verifiedAt'> & { verifiedAt?: number }
): void {
  if (!entry.videoId || isVideoIdBlocked(entry.videoId)) return;
  const map = loadMap();
  const fullEntry: CachedTrackVideoEntry = {
    ...entry,
    fallbackVideoIds: (entry.fallbackVideoIds || []).filter((v) => v && v !== entry.videoId && !isVideoIdBlocked(v)),
    verifiedAt: entry.verifiedAt || Date.now(),
  };
  if (track.id) map[track.id] = fullEntry;
  const metaKey = getMetaCacheKey(track);
  if (metaKey) map[metaKey] = fullEntry;
  saveMap(map);
}
