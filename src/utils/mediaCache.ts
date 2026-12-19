import type { AppLanguage } from '../i18n/useTranslation';
import type { AlbumDetail, AlbumSummary, ArtistProfile } from '../types/music';

const MAX_ALBUM_CACHE = 80;
const MAX_ARTIST_CACHE = 40;
const MAX_SCROLL_CACHE = 60;
const MAX_IMAGE_CACHE = 800;

export const PINNED_ARTIST_PORTRAITS: Record<string, string> = {
  'taylor swift': 'https://cdn-images.dzcdn.net/images/artist/cc2495870fe1a792ad0cdb05501ad5ec/1000x1000-000000-80-0-0.jpg',
};

export function getPinnedArtistPortrait(name?: string | null): string | undefined {
  if (!name) return undefined;
  return PINNED_ARTIST_PORTRAITS[name.trim().toLowerCase()];
}

const albumDetailCache = new Map<string, AlbumDetail>();
const artistProfileCache = new Map<string, ArtistProfile>();
const scrollTopCache = new Map<string, number>();
const seenRevealKeys = new Set<string>();
const loadedImageCache = new Set<string>();

const ARTIST_PROFILE_STORAGE_KEY = 'heaven_artist_profiles_cache_v1';
const ARTWORK_URL_STORAGE_KEY = 'heaven_artwork_url_cache_v1';
const ARTIST_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PERSISTED_ARTISTS = 24;
const MAX_PERSISTED_ARTWORKS = 300;

interface PersistedArtistEntry {
  profile: ArtistProfile;
  savedAt: number;
}

let persistedArtistsLoaded = false;
let persistedArtistsMap: Record<string, PersistedArtistEntry> = {};
let persistedArtworksLoaded = false;
let persistedArtworksMap: Record<string, string> = {};

function ensurePersistedArtistsLoaded(): void {
  if (persistedArtistsLoaded || typeof window === 'undefined') return;
  persistedArtistsLoaded = true;
  try {
    const raw = window.localStorage?.getItem(ARTIST_PROFILE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, PersistedArtistEntry>;
    if (parsed && typeof parsed === 'object') {
      const now = Date.now();
      for (const [k, entry] of Object.entries(parsed)) {
        if (entry?.profile && typeof entry.savedAt === 'number' && now - entry.savedAt < ARTIST_CACHE_TTL_MS) {
          persistedArtistsMap[k] = entry;
          artistProfileCache.set(k, entry.profile);
        }
      }
    }
  } catch {
    persistedArtistsMap = {};
  }
}

function flushPersistedArtists(): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(persistedArtistsMap).sort((a, b) => b[1].savedAt - a[1].savedAt);
    const trimmed = Object.fromEntries(entries.slice(0, MAX_PERSISTED_ARTISTS));
    persistedArtistsMap = trimmed;
    window.localStorage?.setItem(ARTIST_PROFILE_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

function ensurePersistedArtworksLoaded(): void {
  if (persistedArtworksLoaded || typeof window === 'undefined') return;
  persistedArtworksLoaded = true;
  try {
    const raw = window.localStorage?.getItem(ARTWORK_URL_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, string>;
    if (parsed && typeof parsed === 'object') {
      persistedArtworksMap = parsed;
    }
  } catch {
    persistedArtworksMap = {};
  }
}

let artworkFlushTimer: number | null = null;
function scheduleFlushPersistedArtworks(): void {
  if (typeof window === 'undefined' || artworkFlushTimer !== null) return;
  artworkFlushTimer = window.setTimeout(() => {
    artworkFlushTimer = null;
    try {
      const keys = Object.keys(persistedArtworksMap);
      if (keys.length > MAX_PERSISTED_ARTWORKS) {
        const keep = keys.slice(keys.length - MAX_PERSISTED_ARTWORKS);
        const next: Record<string, string> = {};
        for (const k of keep) next[k] = persistedArtworksMap[k];
        persistedArtworksMap = next;
      }
      window.localStorage?.setItem(ARTWORK_URL_STORAGE_KEY, JSON.stringify(persistedArtworksMap));
    } catch {
      // ignore storage quota errors
    }
  }, 600);
}

export function getCachedArtworkUrl(key: string): string | undefined {
  if (!key) return undefined;
  ensurePersistedArtworksLoaded();
  return persistedArtworksMap[key.trim().toLowerCase()];
}

export function setCachedArtworkUrl(key: string, url: string): void {
  if (!key || !url || !/^https:\/\//i.test(url)) return;
  ensurePersistedArtworksLoaded();
  const normKey = key.trim().toLowerCase();
  if (persistedArtworksMap[normKey] === url) return;
  persistedArtworksMap[normKey] = url;
  scheduleFlushPersistedArtworks();
}

function albumCacheKey(albumId: string, lang: AppLanguage): string {
  return `${albumId.trim()}::${lang}`;
}

function artistCacheKey(name: string, lang: AppLanguage): string {
  return `${name.trim().toLowerCase()}::${lang}`;
}

function touchLru<K, V>(map: Map<K, V>, key: K, value: V, maxSize: number): void {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }
  map.set(key, value);
}

export function getCachedAlbum(albumId: string, lang: AppLanguage): AlbumDetail | null {
  if (!albumId) return null;
  const primary = albumCacheKey(albumId, lang);
  const hit = albumDetailCache.get(primary);
  if (hit && Array.isArray(hit.tracks) && hit.tracks.length > 0) {
    touchLru(albumDetailCache, primary, hit, MAX_ALBUM_CACHE);
    return hit;
  }
  return null;
}

export function setCachedAlbum(albumId: string, lang: AppLanguage, detail: AlbumDetail): void {
  if (!albumId || !detail || !Array.isArray(detail.tracks) || detail.tracks.length === 0) return;
  touchLru(albumDetailCache, albumCacheKey(albumId, lang), detail, MAX_ALBUM_CACHE);
}

export function hasCachedAlbum(albumId: string, lang: AppLanguage): boolean {
  if (!albumId) return false;
  const hit = albumDetailCache.get(albumCacheKey(albumId, lang));
  return Boolean(hit && Array.isArray(hit.tracks) && hit.tracks.length > 0);
}

export function warmAlbumSummaryCache(summary: AlbumSummary | null | undefined, lang: AppLanguage): void {
  if (!summary?.id || !summary.tracks || summary.tracks.length === 0) return;
  if (hasCachedAlbum(summary.id, lang)) return;
  setCachedAlbum(summary.id, lang, {
    id: summary.id,
    title: summary.title,
    artist: summary.artist,
    artwork: summary.artwork,
    year: summary.year,
    category: summary.category,
    description: summary.description,
    tracks: summary.tracks,
  });
}

export function getCachedArtistProfile(name: string, lang: AppLanguage): ArtistProfile | null {
  if (!name?.trim()) return null;
  ensurePersistedArtistsLoaded();
  const key = artistCacheKey(name, lang);
  const hit = artistProfileCache.get(key);
  if (hit) {
    touchLru(artistProfileCache, key, hit, MAX_ARTIST_CACHE);
    const pinned = getPinnedArtistPortrait(name);
    if (pinned && (hit.artwork !== pinned || hit.heroBackdrop !== pinned)) {
      const updated = { ...hit, artwork: pinned, heroBackdrop: pinned, heroIsWide: false };
      artistProfileCache.set(key, updated);
      return updated;
    }
    return hit;
  }
  return null;
}

export function setCachedArtistProfile(name: string, lang: AppLanguage, profile: ArtistProfile): void {
  if (!name?.trim() || !profile) return;
  ensurePersistedArtistsLoaded();
  const pinned = getPinnedArtistPortrait(name);
  const normalizedProfile =
    pinned && (profile.artwork !== pinned || profile.heroBackdrop !== pinned)
      ? { ...profile, artwork: pinned, heroBackdrop: pinned, heroIsWide: false }
      : profile;
  const key = artistCacheKey(name, lang);
  touchLru(artistProfileCache, key, normalizedProfile, MAX_ARTIST_CACHE);
  persistedArtistsMap[key] = { profile: normalizedProfile, savedAt: Date.now() };
  flushPersistedArtists();
  if (normalizedProfile.artwork) {
    setCachedArtworkUrl(`artist:${name}`, normalizedProfile.artwork);
  }
  const collections = [
    normalizedProfile.albums,
    normalizedProfile.singlesAndEps,
    normalizedProfile.liveAlbums,
    normalizedProfile.compilations,
    normalizedProfile.appearsOn,
  ];
  for (const list of collections) {
    if (!Array.isArray(list)) continue;
    for (const alb of list) {
      warmAlbumSummaryCache(alb, lang);
    }
  }
}

export function getSavedScrollTop(key: string): number | undefined {
  return scrollTopCache.get(key);
}

export function saveScrollTop(key: string, top: number): void {
  if (!key) return;
  touchLru(scrollTopCache, key, Math.max(0, top), MAX_SCROLL_CACHE);
}

export function clearSavedScrollTop(key: string): void {
  scrollTopCache.delete(key);
}

export function isRevealSeen(key: string): boolean {
  return Boolean(key && seenRevealKeys.has(key));
}

export function markRevealSeen(key: string): void {
  if (!key) return;
  if (seenRevealKeys.size > 300) {
    const first = seenRevealKeys.values().next().value;
    if (first !== undefined) seenRevealKeys.delete(first);
  }
  seenRevealKeys.add(key);
}

export function isImageCachedLoaded(src: string): boolean {
  return Boolean(src && loadedImageCache.has(src));
}

export function markImageCachedLoaded(src: string): void {
  if (!src) return;
  if (loadedImageCache.size >= MAX_IMAGE_CACHE) {
    const first = loadedImageCache.values().next().value;
    if (first !== undefined) loadedImageCache.delete(first);
  }
  loadedImageCache.add(src);
}

export type ArtistVisualMode = 'auto' | 'custom_video' | 'locked_photo' | 'off';

export interface ArtistVisualPref {
  mode: ArtistVisualMode;
  videoUrl?: string;
  videoTitle?: string;
  updatedAt: number;
}

const ARTIST_VISUAL_PREFS_KEY = 'heaven_artist_visual_prefs_v1';

function artistVisualKey(artistName: string): string {
  return artistName.trim().toLowerCase();
}

function loadAllArtistVisualPrefs(): Record<string, ArtistVisualPref> {
  try {
    const raw = localStorage.getItem(ARTIST_VISUAL_PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ArtistVisualPref>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getArtistVisualPref(artistName?: string | null): ArtistVisualPref | null {
  if (!artistName?.trim()) return null;
  const map = loadAllArtistVisualPrefs();
  return map[artistVisualKey(artistName)] || null;
}

export function setArtistVisualPref(
  artistName: string,
  pref: Omit<ArtistVisualPref, 'updatedAt'> | null
): void {
  const key = artistVisualKey(artistName);
  if (!key) return;
  const map = loadAllArtistVisualPrefs();
  if (!pref || pref.mode === 'auto') {
    delete map[key];
  } else {
    map[key] = { ...pref, updatedAt: Date.now() };
  }
  try {
    localStorage.setItem(ARTIST_VISUAL_PREFS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

