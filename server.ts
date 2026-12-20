import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dns from 'dns/promises';
import net from 'net';
import dotenv from 'dotenv';
import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import { isAllowedRequestOrigin, resolveRequestOrigin } from './server/oauthHelpers.ts';
import { type DetectedLyricLang, detectLyricLanguage, fallbackTranslateLines } from './src/utils/lyricsHelpers.ts';
import {
  cleanAudioSearchTitle,
  isOfficialTopicChannel,
  scoreOfficialChannelPriority,
  shouldHardRejectCandidate,
  STREAM_FETCH_TIMEOUT_MS,
  STREAM_ROUND_FALLBACK_MS,
  stripTopicSuffix,
} from './src/utils/audioFilter.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// --- Shared Types ---
export type TrackSource = 'piped' | 'invidious' | 'soundcloud' | 'saavn' | 'audius' | 'resolve';

export interface TrackItem {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  artwork: string;
  source: TrackSource;
  streamUrl?: string;
  videoId?: string;
  fallbackQuery: string;
  trackNumber?: number;
  explicit?: boolean;
}

export interface LyricWord {
  text: string;
  start: number;
  end: number;
  spaceAfter?: boolean;
}

export interface LyricLine {
  start: number;
  end: number;
  text: string;
  words: LyricWord[];
  backingText?: string;
  backingWords?: LyricWord[];
  isBackingOnly?: boolean;
  isInstrumental?: boolean;
}

export interface LyricsResponse {
  mode: 'word' | 'line' | 'plain' | 'none';
  source: string;
  lines: LyricLine[];
  plainText?: string;
  detectedLang?: 'en' | 'ko' | 'ja' | 'th' | 'other';
  explicit?: boolean;
  altCount?: number;
  altIndex?: number;
  sourceQuery?: string;
}

export interface ArtistSummary {
  id?: string;
  name: string;
  genre: string;
  artwork: string;
}

export type ReleaseCategory = 'album' | 'single' | 'ep' | 'live' | 'compilation' | 'appears_on';

export interface AlbumSummary {
  id: string;
  title: string;
  artist: string;
  artwork: string;
  year?: string;
  trackCount?: number;
  category?: ReleaseCategory;
}

// --- Public API Instance Pools ---
const PIPED_INSTANCES = [
  'https://api.piped.private.coffee',
  'https://pipedapi.ducks.party',
];

const INVIDIOUS_INSTANCES = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://invidious.tiekoetter.com',
];

const SAAVN_INSTANCES = [
  'https://jiosaavn-api-privatecvc2.vercel.app',
];

const AUDIUS_HOSTS = [
  'https://discoveryprovider.audius.co',
  'https://discoveryprovider2.audius.co',
  'https://discoveryprovider3.audius.co',
];

// Bounded caches
const streamCache = new Map<string, { url: string; mimeType: string; isHls?: boolean; expiresAt: number }>();
const hlsBufferCache = new Map<string, { buf: Buffer; mimeType: string; expiresAt: number }>();
const searchCache = new Map<string, { items: TrackItem[]; expiresAt: number }>();
const lyricsCache = new Map<string, { data: LyricsResponse; expiresAt: number }>();
const jsonCache = new Map<string, { data: unknown; expiresAt: number }>();

let cachedScClientId: { id: string; expiresAt: number } | null = null;

function setBoundedCache<K, V>(map: Map<K, V>, key: K, val: V, maxEntries = 240) {
  if (map.size >= maxEntries) {
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) map.delete(firstKey);
  }
  map.set(key, val);
}

// --- SSRF Protection ---
function isPrivateOrLoopbackIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/, '');
  if (clean === '::1' || clean === '127.0.0.1' || clean === '0.0.0.0') return true;
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  }
  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) return true;
  }
  return false;
}

const ALLOWED_ARTWORK_SUFFIXES = [
  'mzstatic.com',
  'dzcdn.net',
  'saavncdn.com',
  'sndcdn.com',
  'ytimg.com',
  'ggpht.com',
  'yt3.ggpht.com',
  'googleusercontent.com',
  'scdn.co',
  'spotifycdn.com',
  'audius.co',
  'ipfs.io',
  'private.coffee',
  'ducks.party',
  'kavin.rocks',
  'wikimedia.org',
];

const ALLOWED_AUDIO_SUFFIXES = [
  'saavncdn.com',
  'sndcdn.com',
  'soundcloud.com',
  'soundcloud.cloud',
  'audius.co',
  'googlevideo.com',
  'private.coffee',
  'ducks.party',
  'kavin.rocks',
  'nadeko.net',
  'nerdvpn.de',
  'tiekoetter.com',
];

const ALLOWED_VIDEO_SUFFIXES = [
  'googlevideo.com',
  'private.coffee',
  'ducks.party',
  'kavin.rocks',
  'nadeko.net',
  'nerdvpn.de',
  'tiekoetter.com',
  'mzstatic.com',
];

const dnsSafeHostCache = new Map<string, { allowed: boolean; expiresAt: number }>();

async function validateExternalUrl(rawUrl: string, allowedSuffixes: string[]): Promise<URL | null> {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return null;

    const hostAllowed = allowedSuffixes.some(
      (suffix) =>
        host === suffix ||
        host.endsWith('.' + suffix) ||
        host.includes('creatornode') ||
        host.includes('pipedproxy')
    );
    if (!hostAllowed) return null;

    if (net.isIP(host)) {
      if (isPrivateOrLoopbackIp(host)) return null;
      return parsed;
    }

    const cachedHost = dnsSafeHostCache.get(host);
    if (cachedHost && Date.now() < cachedHost.expiresAt) {
      return cachedHost.allowed ? parsed : null;
    }

    const resolved = await dns.lookup(host, { all: true }).catch(() => []);
    if (!resolved.length) return null;
    for (const addr of resolved) {
      if (isPrivateOrLoopbackIp(addr.address)) {
        setBoundedCache(dnsSafeHostCache, host, { allowed: false, expiresAt: Date.now() + 5 * 60 * 1000 }, 500);
        return null;
      }
    }
    setBoundedCache(dnsSafeHostCache, host, { allowed: true, expiresAt: Date.now() + 5 * 60 * 1000 }, 500);
    return parsed;
  } catch {
    return null;
  }
}

async function validatePublicHttpUrl(rawUrl: string): Promise<URL | null> {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
      return null;
    }

    if (net.isIP(host)) {
      if (isPrivateOrLoopbackIp(host)) return null;
      return parsed;
    }

    const resolved = await dns.lookup(host, { all: true }).catch(() => []);
    if (!resolved.length) return null;
    for (const addr of resolved) {
      if (isPrivateOrLoopbackIp(addr.address)) return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function safeFetchPublicUrl(
  rawUrl: string,
  headers: Record<string, string> = {},
  maxRedirects = 4
): Promise<{ finalUrl: string; status: number; contentType: string; text: string } | null> {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const safeUrl = await validatePublicHttpUrl(currentUrl);
    if (!safeUrl) return null;

    const res = await fetch(safeUrl.toString(), {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9,th;q=0.8',
        ...headers,
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(8500),
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) return null;
      currentUrl = new URL(loc, safeUrl.toString()).toString();
      continue;
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.body) {
      return { finalUrl: safeUrl.toString(), status: res.status, contentType, text: '' };
    }

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    const maxBytes = 2.5 * 1024 * 1024;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          reader.cancel().catch(() => {});
          break;
        }
        chunks.push(value);
      }
    }
    const text = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
    return { finalUrl: safeUrl.toString(), status: res.status, contentType, text };
  }
  return null;
}

// --- Audio-Only & Original-Track Filtering ---
const NON_AUDIO_NOISE_REGEX =
  /\b(official\s*music\s*video|official\s*video|music\s*video|m\/v|\bmv\b|reaction|interview|podcast|behind\s*the\s*scenes|\bvlog\b|teaser|trailer|karaoke|instrumental\s*cover|sped\s*up|nightcore|8d\s*audio|slowed\s*\+?\s*reverb|slowed|hardstyle|mashup|tutorial|review|unboxing|bootleg|dj\s*mix|full\s*bass|bass\s*boosted|extended\s*edit|free\s*dl|fan\s*made|fancam|1\s*hour|\d+\s*hours?|nonstop|vers\.?\s*stage|stage\s*ver|live\s*concert|full\s*album|tiktok|tik\s*tok)\b/i;

const COVER_TRIBUTE_REGEX =
  /\b(cover|covers|tribute|karaoke|lullaby|sleep\s*therapy|sleeptherapy|calming|relaxing|piano\s*version|piano\s*cover|acoustic\s*cover|guitar\s*cover|unplugged\s*cover|parody|reimagined|lo-?fi|instrumental)\b/i;

const EXPLICIT_PROFANITY_REGEX =
  /\b(fuck|fucking|fucked|fucker|motherfucker|motherfucking|shit|shitting|bullshit|bitch|bitches|asshole|cunt|dickhead|slut|whore|nigga|niggas|niggers|pussy|cocksucker|f\*{2,}k|b\*{2,}h|s\*{2,}t|n\*{2,}a)\b/i;

function containsExplicitProfanity(text: string): boolean {
  if (!text) return false;
  return EXPLICIT_PROFANITY_REGEX.test(text);
}

const videoChannelMetaCache = new Map<string, { rawChannel: string; isTopic: boolean; isMusicSong: boolean }>();

function isPureAudioTrack(rawTitle: string, userQuery: string, rawArtistOrAlbum = ''): boolean {
  if (shouldHardRejectCandidate(rawTitle, userQuery, rawArtistOrAlbum)) {
    return false;
  }

  const qLower = userQuery.toLowerCase();
  const allowsModifier = (kw: string) => qLower.includes(kw);

  if (
    !allowsModifier('sped up') &&
    !allowsModifier('nightcore') &&
    !allowsModifier('karaoke') &&
    !allowsModifier('remix') &&
    !allowsModifier('slowed') &&
    !allowsModifier('cover') &&
    !allowsModifier('acoustic') &&
    !allowsModifier('instrumental') &&
    !allowsModifier('live')
  ) {
    if (NON_AUDIO_NOISE_REGEX.test(rawTitle)) return false;
    if (COVER_TRIBUTE_REGEX.test(rawTitle)) return false;
    if (rawArtistOrAlbum && COVER_TRIBUTE_REGEX.test(rawArtistOrAlbum)) return false;
  }
  return true;
}

function artistsShareIdentity(a: string, b: string): boolean {
  const na = normalizeForMatch(a);
  const nb = normalizeForMatch(b);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const tokensA = na.split(' ').filter((w) => w.length >= 2);
  const tokensB = new Set(nb.split(' ').filter((w) => w.length >= 2));
  const overlap = tokensA.filter((w) => tokensB.has(w));
  return overlap.length >= Math.min(2, tokensA.length) && overlap.length > 0;
}

function cleanTrackTitle(raw: string): string {
  return raw
    .replace(
      /\s*[\(\[]\s*(official\s*(music\s*)?(video|audio|lyric\s*video|mv)|lyrics?|visualizer|hd|4k|hq|audio|remastered.*?|explicit|live\s*session)\s*[\)\]]/gi,
      ''
    )
    .replace(/\s*\|\s*.*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function stripParentheticalsForQuery(raw: string): string {
  return cleanAudioSearchTitle(cleanTrackTitle(raw));
}

function normalizeForMatch(str: string): string {
  return cleanTrackTitle(str)
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

// --- SoundCloud Anonymous Public Client ID Discovery ---
async function getSoundCloudClientId(): Promise<string | null> {
  if (cachedScClientId && Date.now() < cachedScClientId.expiresAt) {
    return cachedScClientId.id;
  }
  try {
    const html = await fetch('https://soundcloud.com', {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(4500),
    }).then((r) => r.text());

    const scripts = [...html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"']+\.js/g)].map((m) => m[0]);
    for (const scriptUrl of scripts.slice(-5).reverse()) {
      try {
        const js = await fetch(scriptUrl, { signal: AbortSignal.timeout(4000) }).then((r) => r.text());
        const match = js.match(/client_id\s*:\s*["']([a-zA-Z0-9]{32})["']/);
        if (match?.[1]) {
          cachedScClientId = { id: match[1], expiresAt: Date.now() + 60 * 60 * 1000 };
          return match[1];
        }
      } catch {
        // next
      }
    }
  } catch {
    // ignore
  }
  return null;
}

// --- Artist & Album Metadata Discovery (Deezer + iTunes + Wikipedia) ---
async function searchArtistsDirectory(query: string, limit = 6): Promise<ArtistSummary[]> {
  const results: ArtistSummary[] = [];
  const seen = new Set<string>();

  const [deezerRes, itunesRes] = await Promise.all([
    fetch(`https://api.deezer.com/search/artist?q=${encodeURIComponent(query)}&limit=${limit}`, {
      signal: AbortSignal.timeout(3500),
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=musicArtist&limit=${limit}`, {
      signal: AbortSignal.timeout(3500),
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
  ]);

  const itunesGenres = new Map<string, string>();
  for (const ia of itunesRes?.results || []) {
    if (ia.artistName) {
      itunesGenres.set(ia.artistName.toLowerCase(), ia.primaryGenreName || 'Music');
    }
  }

  const qLower = query.toLowerCase().trim();
  const sortedDeezer = [...(deezerRes?.data || [])].sort(
    (a: { name?: string; nb_fan?: number }, b: { name?: string; nb_fan?: number }) => {
      const aName = (a.name || '').toLowerCase();
      const bName = (b.name || '').toLowerCase();
      const aExact = aName === qLower ? 2 : aName.startsWith(qLower) ? 1 : 0;
      const bExact = bName === qLower ? 2 : bName.startsWith(qLower) ? 1 : 0;
      if (bExact !== aExact) return bExact - aExact;
      return (b.nb_fan || 0) - (a.nb_fan || 0);
    }
  );

  for (const da of sortedDeezer) {
    if (!da.name) continue;
    const key = da.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({
      id: String(da.id),
      name: da.name,
      genre: itunesGenres.get(key) || 'Music',
      artwork: da.picture_xl || da.picture_big || da.picture_medium || '',
    });
  }

  for (const ia of itunesRes?.results || []) {
    if (!ia.artistName) continue;
    const key = ia.artistName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({
      name: ia.artistName,
      genre: ia.primaryGenreName || 'Music',
      artwork: '',
    });
  }

  return results.slice(0, limit);
}

function toHighResAppleArt(url?: string): string {
  return (url || '').replace(/\/\d+x\d+bb([a-z-]*)\./i, '/600x600bb$1.');
}

function normalizeAlbumDedupTitle(title: string): string {
  return title
    .replace(/\s*[\[(]\s*(explicit|clean|deluxe\s*clean|clean\s*version)\s*[\])]/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function classifyDiscographyTier(title: string, trackCount?: number): number {
  const lower = title.toLowerCase();
  if (/\s-\s*single\b/i.test(lower) || (typeof trackCount === 'number' && trackCount <= 2)) return 2;
  if (/\s-\s*ep\b/i.test(lower) || (typeof trackCount === 'number' && trackCount > 2 && trackCount < 6)) return 1;
  return 0; // Studio / Full / Live / Compilation Albums
}

function classifyReleaseCategory(
  title: string,
  releaseArtist: string,
  targetArtist: string,
  trackCount?: number
): ReleaseCategory {
  const lower = title.toLowerCase();
  const relLower = releaseArtist.toLowerCase().trim();
  const targetLower = targetArtist.toLowerCase().trim();

  if (
    relLower &&
    targetLower &&
    relLower !== targetLower &&
    !relLower.startsWith(targetLower) &&
    (relLower.includes('&') || relLower.includes(',') || relLower.includes('feat'))
  ) {
    return 'appears_on';
  }
  if (/\s-\s*single\b/i.test(lower) || (typeof trackCount === 'number' && trackCount <= 3)) {
    return 'single';
  }
  if (/\s-\s*ep\b/i.test(lower) || (typeof trackCount === 'number' && trackCount >= 4 && trackCount <= 6)) {
    return 'ep';
  }
  if (/\b(live|in concert|unplugged|live at|tour live|symphony live)\b/i.test(lower)) {
    return 'live';
  }
  if (/\b(greatest hits|best of|the collection|anthology|complete collection|essentials)\b/i.test(lower)) {
    return 'compilation';
  }
  return 'album';
}

function parseReleaseSortScore(releaseDate?: string, year?: string): number {
  if (releaseDate) {
    const ms = Date.parse(releaseDate);
    if (!Number.isNaN(ms)) return ms;
  }
  if (year && /^\d{4}$/.test(year)) return Date.UTC(Number(year), 0, 1);
  return 0;
}

async function searchAlbumsDirectory(query: string, artistFilter?: string, limit = 24): Promise<AlbumSummary[]> {
  try {
    const hasThai = /[\u0E00-\u0E7F]/.test(query);
    const urls = [
      `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=album&limit=${Math.min(100, limit * 2)}`,
    ];
    if (hasThai) {
      urls.push(
        `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=album&country=th&limit=${Math.min(100, limit * 2)}`
      );
    }

    const responses = await Promise.all(
      urls.map((u) =>
        fetch(u, { signal: AbortSignal.timeout(4000) })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      )
    );

    const albums: Array<AlbumSummary & { _sortScore: number }> = [];
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();

    for (const data of responses) {
      for (const item of data?.results || []) {
        if (!item.collectionId || !item.collectionName) continue;
        const cid = String(item.collectionId);
        if (seenIds.has(cid)) continue;

        if (artistFilter) {
          const aLower = (item.artistName || '').toLowerCase();
          const fLower = artistFilter.toLowerCase();
          if (aLower === 'various artists') continue;
          if (!aLower.includes(fLower) && !fLower.includes(aLower) && !artistsShareIdentity(item.artistName || '', artistFilter)) {
            continue;
          }
        }

        const year = item.releaseDate ? String(item.releaseDate).slice(0, 4) : undefined;
        const titleKey = `${normalizeAlbumDedupTitle(item.collectionName)}::${(item.artistName || '').toLowerCase()}::${year || ''}`;
        if (seenTitles.has(titleKey)) continue;

        seenIds.add(cid);
        seenTitles.add(titleKey);

        albums.push({
          id: cid,
          title: item.collectionName,
          artist: item.artistName || 'Unknown Artist',
          artwork: toHighResAppleArt(item.artworkUrl100),
          year,
          trackCount: item.trackCount || undefined,
          _sortScore: parseReleaseSortScore(item.releaseDate, year),
        });
      }
    }

    albums.sort((a, b) => {
      const tierDiff = classifyDiscographyTier(a.title, a.trackCount) - classifyDiscographyTier(b.title, b.trackCount);
      if (tierDiff !== 0) return tierDiff;
      return b._sortScore - a._sortScore;
    });

    return albums.slice(0, limit).map(({ _sortScore: _ignored, ...rest }) => rest);
  } catch {
    return [];
  }
}

async function fetchFullArtistDiscography(
  artistName: string,
  artistIds: number[]
): Promise<AlbumSummary[]> {
  const urls: string[] = [];
  const uniqueIds = Array.from(new Set(artistIds.filter((id) => Number.isFinite(id) && id > 0)));

  for (const id of uniqueIds.slice(0, 3)) {
    urls.push(`https://itunes.apple.com/lookup?id=${id}&entity=album&limit=200`);
    urls.push(`https://itunes.apple.com/lookup?id=${id}&entity=album&country=th&limit=200`);
  }

  const [lookupResponses, searchBackup] = await Promise.all([
    Promise.all(
      urls.map((u) =>
        fetch(u, { signal: AbortSignal.timeout(4800) })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      )
    ),
    searchAlbumsDirectory(artistName, artistName, 60),
  ]);

  const idSet = new Set(uniqueIds);
  const nameLower = artistName.toLowerCase().trim();
  const seenCollectionIds = new Set<string>();
  const dedupMap = new Map<string, AlbumSummary & { _sortScore: number }>();

  const considerAlbum = (
    item: {
      collectionId?: number | string;
      collectionName?: string;
      artistId?: number;
      artistName?: string;
      artworkUrl100?: string;
      releaseDate?: string;
      trackCount?: number;
    },
    isFromDirectLookup: boolean
  ) => {
    if (!item.collectionId || !item.collectionName) return;
    const cid = String(item.collectionId);
    if (seenCollectionIds.has(cid)) return;

    const aName = item.artistName || '';
    const aLower = aName.toLowerCase().trim();
    if (aLower === 'various artists' && nameLower !== 'various artists') return;

    const matchesArtist =
      (item.artistId && idSet.has(Number(item.artistId))) ||
      artistsShareIdentity(aName, artistName) ||
      (nameLower.length >= 3 && aLower.includes(nameLower)) ||
      (aLower.length >= 3 && nameLower.includes(aLower));
    if (!matchesArtist) return;

    seenCollectionIds.add(cid);
    const artwork = toHighResAppleArt(item.artworkUrl100);
    if (!artwork) return;

    const year = item.releaseDate ? String(item.releaseDate).slice(0, 4) : undefined;
    const dedupKey = `${normalizeAlbumDedupTitle(item.collectionName)}::${year || ''}`;
    const candidate: AlbumSummary & { _sortScore: number } = {
      id: cid,
      title: item.collectionName,
      artist: aName || artistName,
      artwork,
      year,
      trackCount: item.trackCount || undefined,
      category: classifyReleaseCategory(item.collectionName, aName || artistName, artistName, item.trackCount),
      _sortScore: parseReleaseSortScore(item.releaseDate, year),
    };

    const existing = dedupMap.get(dedupKey);
    if (!existing) {
      dedupMap.set(dedupKey, candidate);
    } else {
      // Prefer explicit / higher track count / direct lookup entry
      const candidateClean = /\bclean\b/i.test(candidate.title);
      const existingClean = /\bclean\b/i.test(existing.title);
      if ((existingClean && !candidateClean) || (isFromDirectLookup && (candidate.trackCount || 0) > (existing.trackCount || 0))) {
        dedupMap.set(dedupKey, candidate);
      }
    }
  };

  for (const data of lookupResponses) {
    for (const item of data?.results || []) {
      if (item.wrapperType !== 'collection') continue;
      considerAlbum(item, true);
    }
  }

  for (const alb of searchBackup) {
    considerAlbum(
      {
        collectionId: alb.id,
        collectionName: alb.title,
        artistName: alb.artist,
        artworkUrl100: alb.artwork,
        releaseDate: alb.year ? `${alb.year}-01-01` : undefined,
        trackCount: alb.trackCount,
      },
      false
    );
  }

  const all = Array.from(dedupMap.values());
  all.sort((a, b) => {
    const tierDiff = classifyDiscographyTier(a.title, a.trackCount) - classifyDiscographyTier(b.title, b.trackCount);
    if (tierDiff !== 0) return tierDiff;
    return b._sortScore - a._sortScore;
  });

  return all.map(({ _sortScore: _ignored, ...rest }) => rest);
}

const PINNED_ARTIST_PORTRAITS: Record<string, string> = {
  'taylor swift': 'https://cdn-images.dzcdn.net/images/artist/cc2495870fe1a792ad0cdb05501ad5ec/1000x1000-000000-80-0-0.jpg',
};

const resolvedArtistPortraitRegistry = new Map<string, string>();

async function fetchAuthenticArtistPortrait(name: string): Promise<string> {
  const lower = name.toLowerCase().trim();
  const pinned = PINNED_ARTIST_PORTRAITS[lower];
  if (pinned) return pinned;

  const remembered = resolvedArtistPortraitRegistry.get(lower);
  if (remembered) return remembered;

  const [deezerRes, wikiRes] = await Promise.all([
    fetch(`https://api.deezer.com/search/artist?q=${encodeURIComponent(name)}&limit=3`, {
      signal: AbortSignal.timeout(3500),
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(name)}`, {
      signal: AbortSignal.timeout(3500),
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
  ]);

  const sortedDz = [...(deezerRes?.data || [])].sort(
    (a: { name?: string; nb_fan?: number }, b: { name?: string; nb_fan?: number }) => {
      const aExact = a.name?.toLowerCase() === lower ? 2 : a.name?.toLowerCase().includes(lower) ? 1 : 0;
      const bExact = b.name?.toLowerCase() === lower ? 2 : b.name?.toLowerCase().includes(lower) ? 1 : 0;
      if (bExact !== aExact) return bExact - aExact;
      return (b.nb_fan || 0) - (a.nb_fan || 0);
    }
  );
  const dzMatch = sortedDz[0];

  const found =
    dzMatch?.picture_xl ||
    dzMatch?.picture_big ||
    wikiRes?.originalimage?.source ||
    wikiRes?.thumbnail?.source ||
    '';

  if (found) {
    setBoundedCache(resolvedArtistPortraitRegistry, lower, found, 300);
  }
  return found;
}

interface ItunesSongMeta {
  artwork: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  duration: number;
  explicit?: boolean;
}

async function searchItunesSongsMeta(query: string): Promise<ItunesSongMeta[]> {
  try {
    const hasThai = /[\u0E00-\u0E7F]/.test(query);
    const urls = [
      `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=25`,
    ];
    if (hasThai) {
      urls.push(
        `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&country=th&limit=25`
      );
    }

    let responses = await Promise.all(
      urls.map((u) =>
        fetch(u, { signal: AbortSignal.timeout(3500) })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      )
    );

    const combinedCount = responses.reduce((sum, r) => sum + ((r?.results || []).length), 0);
    if (!hasThai && combinedCount < 4) {
      const thFallback = await fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&country=th&limit=25`,
        { signal: AbortSignal.timeout(3000) }
      )
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      if (thFallback) responses = [...responses, thFallback];
    }

    const out: ItunesSongMeta[] = [];
    const seen = new Set<string>();

    for (const data of responses) {
      for (const item of data?.results || []) {
        if (!item.trackName || !item.artistName) continue;
        const artwork = toHighResAppleArt(item.artworkUrl100);
        if (!artwork) continue;
        const key = `${normalizeForMatch(item.trackName)}::${normalizeForMatch(item.artistName)}`;
        if (seen.has(key)) continue;
        seen.add(key);

        out.push({
          artwork,
          title: item.trackName,
          artist: item.artistName,
          album: item.collectionName || 'Single',
          genre: item.primaryGenreName || 'Music',
          duration: Math.round((item.trackTimeMillis || 180000) / 1000),
          explicit: item.trackExplicitness === 'explicit',
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

function findMatchingItunesMeta(
  track: { title: string; artist: string },
  itunesList: ItunesSongMeta[]
): ItunesSongMeta | undefined {
  if (!itunesList.length) return undefined;
  const normTitle = normalizeForMatch(track.title);
  if (!normTitle) return undefined;

  const titleMatches = itunesList.filter((e) => {
    const eNorm = normalizeForMatch(e.title);
    return eNorm === normTitle || (normTitle.length > 3 && eNorm.length > 3 && (eNorm.includes(normTitle) || normTitle.includes(eNorm)));
  });

  if (!titleMatches.length) return undefined;
  return (
    titleMatches.find((m) => artistsShareIdentity(track.artist, m.artist)) ||
    titleMatches.find(
      (m) =>
        track.artist.toLowerCase().includes(m.artist.toLowerCase()) ||
        m.artist.toLowerCase().includes(track.artist.toLowerCase())
    )
  );
}

async function ensureAppleMusicTrackArtwork(tracks: TrackItem[], maxLookups = 12): Promise<TrackItem[]> {
  const result = [...tracks];
  const indices: number[] = [];

  for (let i = 0; i < result.length && indices.length < maxLookups; i++) {
    const art = result[i].artwork || '';
    const needsArt = !/mzstatic\.com/i.test(art);
    const needsExplicit = typeof result[i].explicit !== 'boolean';
    if (needsArt || needsExplicit) {
      indices.push(i);
    }
  }
  if (!indices.length) return result;

  let cursor = 0;
  const worker = async () => {
    while (cursor < indices.length) {
      const idx = indices[cursor++];
      const t = result[idx];
      const cleanT = cleanTrackTitle(t.title);
      const q = `${t.artist === 'Unknown Artist' || t.artist === 'Audius Artist' ? '' : t.artist} ${cleanT}`.trim();
      if (!q) continue;

      try {
        const hasThai = /[\u0E00-\u0E7F]/.test(q);
        const endpoint = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=5${
          hasThai ? '&country=th' : ''
        }`;
        let res = await fetch(endpoint, { signal: AbortSignal.timeout(2400) });
        let data = res.ok ? await res.json() : null;
        if (!hasThai && !(data?.results?.length)) {
          res = await fetch(
            `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&country=th&limit=5`,
            { signal: AbortSignal.timeout(2200) }
          );
          if (res.ok) data = await res.json();
        }

        const hits: Array<{
          trackName?: string;
          artistName?: string;
          collectionName?: string;
          artworkUrl100?: string;
          trackTimeMillis?: number;
          trackExplicitness?: string;
        }> = data?.results || [];
        if (!hits.length) continue;

        const normT = normalizeForMatch(cleanT);
        const exactMatch =
          hits.find(
            (h) =>
              h.trackName &&
              h.artistName &&
              artistsShareIdentity(t.artist, h.artistName) &&
              (normalizeForMatch(h.trackName) === normT ||
                normalizeForMatch(h.trackName).includes(normT) ||
                normT.includes(normalizeForMatch(h.trackName)))
          ) ||
          hits.find((h) => h.trackName && normalizeForMatch(h.trackName) === normT) ||
          hits.find(
            (h) =>
              h.trackName &&
              normT.length > 4 &&
              (normalizeForMatch(h.trackName).includes(normT) || normT.includes(normalizeForMatch(h.trackName)))
          );

        const appleArt = toHighResAppleArt(exactMatch?.artworkUrl100);
        if (exactMatch) {
          result[idx] = {
            ...t,
            artwork: !/mzstatic\.com/i.test(t.artwork || '') && appleArt ? appleArt : t.artwork,
            explicit:
              Boolean(t.explicit) ||
              exactMatch.trackExplicitness === 'explicit' ||
              containsExplicitProfanity(t.title),
            album:
              (t.album === 'Single' || t.album === 'Audius' || t.album === 'Imported Playlist') &&
              exactMatch.collectionName
                ? exactMatch.collectionName
                : t.album,
          };
        }
      } catch {
        // Keep original artwork if Apple Music lookup fails
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(6, indices.length) }, () => worker()));
  return result;
}

// --- Public Audio Stream Providers ---
function pickBestSoundCloudTranscoding(
  transcodings: Array<{ url?: string; format?: { protocol?: string; mime_type?: string } }> = []
): { url: string; protocol: 'progressive' | 'hls'; mimeType: string } | null {
  const progMp3 = transcodings.find(
    (tr) => tr.url && tr.format?.protocol === 'progressive' && tr.format?.mime_type?.includes('audio/mpeg')
  );
  if (progMp3?.url) return { url: progMp3.url, protocol: 'progressive', mimeType: 'audio/mpeg' };

  const progMp4 = transcodings.find(
    (tr) => tr.url && tr.format?.protocol === 'progressive' && tr.format?.mime_type?.includes('audio/mp4')
  );
  if (progMp4?.url) return { url: progMp4.url, protocol: 'progressive', mimeType: 'audio/mp4' };

  const hlsMp4 = transcodings.find(
    (tr) => tr.url && tr.format?.protocol === 'hls' && tr.format?.mime_type?.includes('audio/mp4')
  );
  if (hlsMp4?.url) return { url: hlsMp4.url, protocol: 'hls', mimeType: 'audio/mp4' };

  const hlsMp3 = transcodings.find(
    (tr) => tr.url && tr.format?.protocol === 'hls' && tr.format?.mime_type?.includes('audio/mpeg')
  );
  if (hlsMp3?.url) return { url: hlsMp3.url, protocol: 'hls', mimeType: 'audio/mpeg' };

  return null;
}

async function searchSoundCloud(query: string, limit = 10): Promise<TrackItem[]> {
  const clientId = await getSoundCloudClientId();
  if (!clientId) return [];
  try {
    const url = `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(query)}&client_id=${clientId}&limit=${limit * 2}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) cachedScClientId = null;
      return [];
    }
    const data = await res.json();
    const results: TrackItem[] = [];

    for (const t of data.collection || []) {
      if (t.policy === 'SNIP' || t.policy === 'BLOCK') continue;
      const durSec = Math.round((t.duration || 0) / 1000);
      if (durSec < 45 || durSec > 600) continue;

      const rawTitle = t.title || 'Unknown Track';
      const rawArtist = t.user?.username || 'Unknown Artist';
      const albumTitle = t.publisher_metadata?.album_title || 'Single';
      if (!isPureAudioTrack(rawTitle, query, `${rawArtist} ${albumTitle} ${t.tag_list || ''}`)) continue;

      const picked = pickBestSoundCloudTranscoding(t.media?.transcodings || []);
      if (!picked) continue;

      // For "Artist - Title" or "Title - Artist" re-uploads, infer canonical artist/title cleanly when uploader differs
      let displayTitle = cleanTrackTitle(rawTitle);
      let displayArtist = rawArtist;
      const dashParts = rawTitle.match(/^(.{2,60}?)\s*[-–]\s*(.{2,})$/);
      if (dashParts && !t.user?.verified && !artistsShareIdentity(rawArtist, dashParts[1])) {
        const leftNorm = normalizeForMatch(dashParts[1]);
        const rightNorm = normalizeForMatch(dashParts[2]);
        const qNorm = normalizeForMatch(query);
        const qTokens = new Set(qNorm.split(' ').filter((w) => w.length >= 2));
        const leftHits = leftNorm.split(' ').filter((w) => qTokens.has(w)).length;
        const rightHits = rightNorm.split(' ').filter((w) => qTokens.has(w)).length;
        if (leftNorm && rightNorm && (leftHits > 0 || rightHits > 0 || artistsShareIdentity(rawArtist, dashParts[2]))) {
          if (artistsShareIdentity(rawArtist, dashParts[2]) && !artistsShareIdentity(rawArtist, dashParts[1])) {
            displayArtist = dashParts[2].trim();
            displayTitle = cleanTrackTitle(dashParts[1]);
          } else {
            displayArtist = dashParts[1].trim();
            displayTitle = cleanTrackTitle(dashParts[2]);
          }
        } else {
          continue;
        }
      }

      const art = (t.artwork_url || t.user?.avatar_url || '').replace('-large.', '-t500x500.');

      results.push({
        id: `sc:${t.id}`,
        title: displayTitle,
        artist: displayArtist,
        album: albumTitle,
        duration: durSec,
        artwork: art,
        source: 'soundcloud',
        explicit: Boolean(t.publisher_metadata?.explicit) || containsExplicitProfanity(rawTitle),
        fallbackQuery: `${displayArtist} ${displayTitle}`,
      });

      setBoundedCache(streamCache, `sc:${t.id}:transcoding`, {
        url: `${picked.url}?client_id=${clientId}`,
        mimeType: picked.mimeType,
        isHls: picked.protocol === 'hls',
        expiresAt: Date.now() + 30 * 60 * 1000,
      });

      if (results.length >= limit) break;
    }
    return results;
  } catch {
    return [];
  }
}

async function searchSaavn(query: string, limit = 8): Promise<TrackItem[]> {
  for (const base of SAAVN_INSTANCES) {
    try {
      const endpoint = `${base}/search/songs?query=${encodeURIComponent(query)}&limit=${limit * 2}`;
      const res = await fetch(endpoint, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) continue;
      const json = await res.json();
      const list = json?.data?.results || [];
      if (!list.length) continue;

      const parsed = list
        .map((item: {
          id: string;
          name: string;
          duration?: number | string;
          explicitContent?: string | number | boolean;
          explicit_content?: string | number | boolean;
          album?: { name?: string };
          artists?: { primary?: Array<{ name?: string }> };
          primaryArtists?: string;
          image?: Array<{ url?: string; link?: string }>;
          downloadUrl?: Array<{ url?: string; link?: string }>;
        }): TrackItem | null => {
          const title = decodeHtmlEntities(item.name || 'Unknown Track');
          const albumName = decodeHtmlEntities(item.album?.name || 'Single');
          const artist = decodeHtmlEntities(
            item.artists?.primary?.map((a) => a.name).filter(Boolean).join(', ') ||
              item.primaryArtists ||
              'Unknown Artist'
          );
          if (!isPureAudioTrack(title, query, `${artist} ${albumName}`)) return null;

          const dl = item.downloadUrl || [];
          const best = dl[dl.length - 1];
          const streamUrl = best?.url || best?.link;
          if (!streamUrl) return null;

          const imgs = item.image || [];
          const bestImg = imgs[imgs.length - 1];
          const artwork = bestImg?.url || bestImg?.link || '';
          const dur = Number(item.duration) || 180;

          const id = `saavn:${item.id}`;
          setBoundedCache(streamCache, id, {
            url: streamUrl,
            mimeType: 'audio/mp4',
            expiresAt: Date.now() + 6 * 60 * 60 * 1000,
          });

          const rawExp = item.explicitContent ?? item.explicit_content;
          const isExplicit =
            rawExp === true ||
            rawExp === 1 ||
            rawExp === '1' ||
            rawExp === 'true' ||
            containsExplicitProfanity(title);

          return {
            id,
            title: cleanTrackTitle(title),
            artist,
            album: albumName,
            duration: dur,
            artwork,
            source: 'saavn',
            streamUrl,
            explicit: isExplicit,
            fallbackQuery: `${artist} ${cleanTrackTitle(title)}`,
          };
        })
        .filter((x: TrackItem | null): x is TrackItem => x !== null)
        .slice(0, limit);

      if (parsed.length > 0) return parsed;
    } catch {
      // next instance
    }
  }
  return [];
}

async function searchAudius(query: string, limit = 6): Promise<TrackItem[]> {
  for (const host of AUDIUS_HOSTS) {
    try {
      const url = `${host}/v1/tracks/search?query=${encodeURIComponent(query)}&app_name=HeavenMusic&limit=${limit}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) continue;
      const json = await res.json();
      const list = json?.data || [];
      if (!list.length) continue;

      return list
        .filter(
          (t: { duration?: number; is_streamable?: boolean; title?: string }) =>
            (t.duration || 0) >= 45 &&
            (t.duration || 0) <= 660 &&
            t.is_streamable !== false &&
            isPureAudioTrack(t.title || '', query)
        )
        .map((t: {
          id: string;
          title: string;
          duration: number;
          user?: { name?: string };
          artwork?: { '480x480'?: string; '1000x1000'?: string; '150x150'?: string };
        }): TrackItem => {
          const id = `audius:${t.id}`;
          const streamUrl = `${host}/v1/tracks/${t.id}/stream?app_name=HeavenMusic`;
          setBoundedCache(streamCache, id, {
            url: streamUrl,
            mimeType: 'audio/mpeg',
            expiresAt: Date.now() + 6 * 60 * 60 * 1000,
          });
          return {
            id,
            title: cleanTrackTitle(t.title || 'Untitled'),
            artist: t.user?.name || 'Audius Artist',
            album: 'Audius',
            duration: Number(t.duration) || 180,
            artwork: t.artwork?.['1000x1000'] || t.artwork?.['480x480'] || t.artwork?.['150x150'] || '',
            source: 'audius',
            streamUrl,
            fallbackQuery: `${t.user?.name || ''} ${cleanTrackTitle(t.title || '')}`,
          };
        });
    } catch {
      // next host
    }
  }
  return [];
}

async function searchPiped(query: string, limit = 6, originalTitleHint = ''): Promise<TrackItem[]> {
  for (const base of PIPED_INSTANCES.slice(0, 4)) {
    try {
      const res = await fetch(`${base}/search?q=${encodeURIComponent(query)}&filter=music_songs`, {
        signal: AbortSignal.timeout(STREAM_FETCH_TIMEOUT_MS),
      });
      if (!res.ok) continue;
      const json = await res.json();
      const items = json?.items || [];
      if (!items.length) continue;

      return items
        .slice(0, limit * 2)
        .map((item: {
          url?: string;
          title?: string;
          uploaderName?: string;
          duration?: number;
          thumbnail?: string;
        }): TrackItem | null => {
          const match = item.url?.match(/v=([a-zA-Z0-9_-]{11})/);
          if (!match?.[1]) return null;
          const rawTitle = item.title || 'Unknown';
          const rawUploader = (item.uploaderName || '').trim();
          const titleBasis = originalTitleHint || query;
          if (shouldHardRejectCandidate(rawTitle, titleBasis, rawUploader)) return null;
          if (!isPureAudioTrack(rawTitle, titleBasis, rawUploader)) return null;

          const videoId = match[1];
          const dur = Number(item.duration) || 0;
          if (dur > 0 && (dur < 40 || dur > 720)) return null;

          const isTopic = isOfficialTopicChannel(rawUploader);
          setBoundedCache(
            videoChannelMetaCache,
            videoId,
            { rawChannel: rawUploader, isTopic, isMusicSong: true },
            500
          );

          const title = cleanTrackTitle(rawTitle);
          const artist = stripTopicSuffix(rawUploader) || 'Unknown Artist';
          return {
            id: `piped:${videoId}`,
            videoId,
            title,
            artist,
            album: 'Single',
            duration: dur,
            artwork: item.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            source: 'piped',
            fallbackQuery: `${artist} ${title}`,
          };
        })
        .filter((x: TrackItem | null): x is TrackItem => x !== null)
        .slice(0, limit);
    } catch {
      // next instance
    }
  }
  return [];
}

function enrichTracksWithItunes(
  tracks: TrackItem[],
  itunesList: Array<{ artwork: string; title: string; artist: string; album: string; explicit?: boolean }>
): TrackItem[] {
  if (!itunesList.length) return tracks;
  return tracks.map((track) => {
    const tLower = track.title.toLowerCase();
    const aLower = track.artist.toLowerCase();
    const match = itunesList.find(
      (e) =>
        (tLower.includes(e.title.toLowerCase()) || e.title.toLowerCase().includes(tLower)) &&
        (aLower.includes(e.artist.toLowerCase()) || e.artist.toLowerCase().includes(aLower))
    );
    if (match) {
      return {
        ...track,
        artwork: match.artwork || track.artwork,
        album: track.album === 'Single' ? match.album : track.album,
        explicit: Boolean(track.explicit || match.explicit || containsExplicitProfanity(track.title)),
      };
    }
    return track;
  });
}

async function performUnifiedTrackSearch(query: string): Promise<TrackItem[]> {
  const cacheKey = `tracks_v3::${query.toLowerCase().trim()}`;
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) return cached.items;

  const [saavn, sc, piped, audius, itunesList] = await Promise.all([
    searchSaavn(query, 10),
    searchSoundCloud(query, 8),
    searchPiped(query, 6),
    searchAudius(query, 4),
    searchItunesSongsMeta(query),
  ]);

  // Prioritize official licensed JioSaavn studio tracks first, then filter/rank against canonical Apple Music metadata
  const rawPool = [...saavn, ...sc, ...audius, ...piped];
  const canonArtists = Array.from(new Set(itunesList.map((e) => e.artist))).filter(Boolean);
  const scoredPool = rawPool
    .map((track) => {
      const normTitle = normalizeForMatch(track.title);
      const canonMatches = itunesList.filter(
        (e) =>
          normalizeForMatch(e.title) === normTitle ||
          (normTitle.length > 4 &&
            (normalizeForMatch(e.title).includes(normTitle) || normTitle.includes(normalizeForMatch(e.title))))
      );

      let score = track.source === 'saavn' ? 50 : track.source === 'audius' ? 10 : 0;
      const matchesQueryArtist = artistsShareIdentity(track.artist, query);
      const matchedCanon = findMatchingItunesMeta(track, canonMatches);

      if (matchedCanon) {
        score += 95;
        if (Math.abs(track.duration - matchedCanon.duration) <= 12) score += 25;
      } else if (matchesQueryArtist) {
        score += 85;
      } else if (canonMatches.length > 0) {
        // Canonical track title matches a known artist, and uploader/artist matches neither canonical artist nor query -> cover!
        score -= 140;
      } else if (canonArtists.length > 0 && track.source !== 'saavn') {
        const matchesAnyCanonArtist = canonArtists.some((ca) => artistsShareIdentity(track.artist, ca));
        if (!matchesAnyCanonArtist) {
          score -= 35;
        }
      }

      if (/(live\s+(at|from)|concert|arena|world\s*tour)/i.test(track.title)) {
        score -= 25;
      }

      const enriched: TrackItem = matchedCanon
        ? {
            ...track,
            artwork: matchedCanon.artwork || track.artwork,
            album: track.album === 'Single' || track.album === 'Audius' ? matchedCanon.album : track.album,
            explicit: typeof track.explicit === 'boolean' ? track.explicit : Boolean(matchedCanon.explicit),
          }
        : track;

      return { track: enriched, score };
    })
    .filter((entry) => entry.score >= 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.track);

  const seen = new Set<string>();
  const deduped: TrackItem[] = [];
  for (const item of scoredPool) {
    const key = `${normalizeForMatch(item.title)}::${normalizeForMatch(item.artist).slice(0, 18)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
  }

  // Fill authentic Apple Music covers for any top tracks still lacking mzstatic.com artwork
  const withAppleCovers = await ensureAppleMusicTrackArtwork(deduped, 12);

  if (withAppleCovers.length > 0) {
    setBoundedCache(searchCache, cacheKey, { items: withAppleCovers, expiresAt: Date.now() + 15 * 60 * 1000 });
  }
  return withAppleCovers;
}

// --- Multi-Instance Stream Resolution + Direct YouTube Embed Discovery ---
interface YtDirectVideoCandidate {
  videoId: string;
  title: string;
  channel: string;
  rawChannel?: string;
  isTopic?: boolean;
  isMusicSong?: boolean;
  duration: number;
}

const streamInFlight = new Map<
  string,
  Promise<{ url: string; mimeType: string; isHls?: boolean; resolvedFrom: string } | null>
>();

function parseYouTubeLengthSeconds(text?: string): number {
  if (!text) return 0;
  const parts = text.trim().split(':').map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

/**
 * Queries YouTube Music's official Songs search filter (`EgWKAQIIAWoKEAMQBBAJEAoQBQ==`)
 * so original artist/Topic audio tracks are prioritized over covers, remixes, or music videos.
 */
async function searchYouTubeMusicSongs(query: string, limit = 10): Promise<YtDirectVideoCandidate[]> {
  const cleanQ = query.trim();
  if (!cleanQ) return [];
  const cacheKey = `ytm_songs_v1::${cleanQ.toLowerCase()}`;
  const cached = jsonCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return (cached.data as YtDirectVideoCandidate[]).slice(0, limit);
  }

  try {
    const res = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'th,en-US;q=0.9,en;q=0.8',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20241120.01.00',
            hl: 'th',
            gl: 'TH',
          },
        },
        query: cleanQ,
        // Official YouTube Music Songs-only filter
        params: 'EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D',
      }),
      signal: AbortSignal.timeout(STREAM_FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const sections =
      data?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];

    const candidates: YtDirectVideoCandidate[] = [];
    const seenIds = new Set<string>();

    for (const sec of sections) {
      const shelfItems = sec?.musicShelfRenderer?.contents || [];
      for (const item of shelfItems) {
        const renderer = item?.musicResponsiveListItemRenderer;
        if (!renderer) continue;
        const videoId =
          renderer?.playlistItemData?.videoId ||
          renderer?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;
        if (!videoId || seenIds.has(videoId)) continue;
        seenIds.add(videoId);

        const cols = (renderer?.flexColumns || []).map((fc: {
          musicResponsiveListItemFlexColumnRenderer?: { text?: { runs?: Array<{ text?: string }> } };
        }) =>
          (fc?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [])
            .map((r) => r.text || '')
            .join('')
            .trim()
        );
        const title = cols[0] || '';
        const meta = cols[1] || '';
        const metaParts = meta.split(/\s*[•·]\s*/).map((p: string) => p.trim()).filter(Boolean);
        const artistPart = metaParts[0] || '';
        const durPart = metaParts.find((p: string) => /^\d{1,2}:\d{2}(?::\d{2})?$/.test(p));
        const dur = parseYouTubeLengthSeconds(durPart);
        if (!title || (dur > 0 && (dur < 40 || dur > 720))) continue;

        const rawChannel = artistPart ? `${artistPart} - Topic` : '';
        setBoundedCache(
          videoChannelMetaCache,
          videoId,
          { rawChannel, isTopic: Boolean(artistPart), isMusicSong: true },
          500
        );

        candidates.push({
          videoId,
          title,
          channel: stripTopicSuffix(artistPart),
          rawChannel,
          isTopic: Boolean(artistPart),
          isMusicSong: true,
          duration: dur,
        });
        if (candidates.length >= Math.max(limit * 2, 16)) break;
      }
      if (candidates.length >= Math.max(limit * 2, 16)) break;
    }

    if (candidates.length > 0) {
      setBoundedCache(jsonCache, cacheKey, { data: candidates, expiresAt: Date.now() + 30 * 60 * 1000 });
    }
    return candidates.slice(0, limit);
  } catch {
    return [];
  }
}

async function searchYouTubeDirect(query: string, limit = 8): Promise<YtDirectVideoCandidate[]> {
  const cleanQ = query.trim();
  if (!cleanQ) return [];
  const cacheKey = `yt_direct_v2::${cleanQ.toLowerCase()}`;
  const cached = jsonCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return (cached.data as YtDirectVideoCandidate[]).slice(0, limit);
  }

  try {
    const res = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQ)}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'th,en-US;q=0.9,en;q=0.8',
      },
      signal: AbortSignal.timeout(STREAM_FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const match = html.match(/var\s+ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
    if (!match?.[1]) return [];

    const data = JSON.parse(match[1]);
    const sections = data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
    const candidates: YtDirectVideoCandidate[] = [];
    const seenIds = new Set<string>();

    for (const sec of sections) {
      const items = sec?.itemSectionRenderer?.contents || [];
      for (const item of items) {
        const v = item?.videoRenderer;
        if (!v?.videoId || seenIds.has(v.videoId)) continue;
        seenIds.add(v.videoId);

        const title =
          v.title?.runs?.map((r: { text?: string }) => r.text || '').join('') || v.title?.simpleText || '';
        const rawOwner = (v.ownerText?.runs?.[0]?.text || v.longBylineText?.runs?.[0]?.text || '').trim();
        const isTopic = isOfficialTopicChannel(rawOwner);
        const channel = stripTopicSuffix(rawOwner);
        const dur = parseYouTubeLengthSeconds(v.lengthText?.simpleText);
        if (!title || (dur > 0 && (dur < 40 || dur > 720))) continue;

        setBoundedCache(
          videoChannelMetaCache,
          v.videoId,
          { rawChannel: rawOwner, isTopic, isMusicSong: false },
          500
        );

        candidates.push({
          videoId: v.videoId,
          title,
          channel,
          rawChannel: rawOwner,
          isTopic,
          isMusicSong: false,
          duration: dur,
        });
        if (candidates.length >= Math.max(limit * 2, 12)) break;
      }
      if (candidates.length >= Math.max(limit * 2, 12)) break;
    }

    if (candidates.length > 0) {
      setBoundedCache(jsonCache, cacheKey, { data: candidates, expiresAt: Date.now() + 30 * 60 * 1000 });
    }
    return candidates.slice(0, limit);
  } catch {
    return [];
  }
}

async function checkYoutubeEmbeddable(videoId: string): Promise<boolean> {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return false;
  const cacheKey = `yt_embed_ok_v1::${videoId}`;
  const cached = jsonCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return Boolean(cached.data);
  }

  try {
    const res = await fetch(`https://www.youtube.com/embed/${videoId}`, {
      headers: {
        Referer: 'https://heaven-music.app/',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'th,en-US;q=0.9,en;q=0.8',
      },
      signal: AbortSignal.timeout(3200),
    });
    if (!res.ok) {
      setBoundedCache(jsonCache, cacheKey, { data: false, expiresAt: Date.now() + 60 * 60 * 1000 });
      return false;
    }
    const html = await res.text();
    const statusMatch = html.match(/"previewPlayabilityStatus"\s*:\s*\{[^}]*"status"\s*:\s*"([A-Z_]+)"/);
    const status = statusMatch?.[1];
    const embeddable = status
      ? status === 'OK'
      : !/EMBEDDER_IDENTITY_MISSING_REFERRER|UNPLAYABLE|Video unavailable/i.test(html);

    setBoundedCache(jsonCache, cacheKey, { data: embeddable, expiresAt: Date.now() + 6 * 60 * 60 * 1000 });
    return embeddable;
  } catch {
    return true;
  }
}

function extractMatchTokens(str: string): string[] {
  return normalizeForMatch(str)
    .split(' ')
    .filter((w) => w.length >= 2);
}

async function resolveEmbedCandidatesForTrack(params: {
  id?: string;
  q?: string;
  artist?: string;
  title?: string;
  duration?: number;
  excludeVideoIds?: Set<string>;
}): Promise<{
  videoId: string;
  fallbackVideoIds: string[];
  duration: number;
  title: string;
  artist: string;
} | null> {
  const id = (params.id || '').trim();
  let targetArtist = (params.artist || '').trim();
  let targetTitle = (params.title || '').trim();
  let targetDuration = Number(params.duration || 0) || 0;
  let queryToSearch = (params.q || '').trim();
  const exclude = params.excludeVideoIds || new Set<string>();

  if (id.startsWith('piped:')) {
    const rawVid = id.slice('piped:'.length).trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(rawVid) && !exclude.has(rawVid)) {
      const ok = await checkYoutubeEmbeddable(rawVid);
      if (ok) {
        return {
          videoId: rawVid,
          fallbackVideoIds: [],
          duration: targetDuration,
          title: targetTitle || queryToSearch,
          artist: targetArtist,
        };
      }
    }
  } else if (id.startsWith('resolve:')) {
    const rawPayload = id.slice('resolve:'.length);
    if (rawPayload.includes('|')) {
      const [aPart, tPart, dPart] = rawPayload.split('|');
      if (!targetArtist) targetArtist = decodeURIComponent(aPart || '').trim();
      if (!targetTitle) targetTitle = decodeURIComponent(tPart || '').trim();
      if (!targetDuration) targetDuration = Number(dPart || 0) || 0;
    } else if (!queryToSearch) {
      queryToSearch = decodeURIComponent(rawPayload).trim();
    }
  }

  if (!queryToSearch) {
    queryToSearch = [targetArtist, targetTitle].filter(Boolean).join(' ').trim();
  }
  if (!queryToSearch) return null;

  const strippedTitle = stripParentheticalsForQuery(targetTitle || queryToSearch);
  const originalTitleBasis = targetTitle || queryToSearch;
  const latinOnly = strippedTitle.replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
  const nativeOnly = strippedTitle.replace(/[a-zA-Z0-9\s\-_.,!?()[\]'"/]+/g, ' ').replace(/\s+/g, ' ').trim();
  const hasMixedScript = Boolean(latinOnly.length >= 2 && nativeOnly.length >= 1 && latinOnly !== strippedTitle);

  const round1Query =
    strippedTitle && targetArtist
      ? `${strippedTitle} ${targetArtist}`.trim()
      : [strippedTitle || targetTitle, targetArtist].filter(Boolean).join(' ').trim() || queryToSearch;

  const titleAliases = [targetTitle, strippedTitle, hasMixedScript ? latinOnly : '', hasMixedScript ? nativeOnly : '']
    .map((x) => (x || '').trim())
    .filter(Boolean);

  const uniqueMap = new Map<string, YtDirectVideoCandidate>();
  const addCandidates = (list: YtDirectVideoCandidate[]) => {
    for (const c of list) {
      if (!exclude.has(c.videoId) && !uniqueMap.has(c.videoId)) {
        uniqueMap.set(c.videoId, c);
      } else if (c.isMusicSong && uniqueMap.has(c.videoId)) {
        // Upgrade existing entry if also returned by YouTube Music Songs filter
        const prev = uniqueMap.get(c.videoId)!;
        uniqueMap.set(c.videoId, {
          ...prev,
          isMusicSong: true,
          isTopic: prev.isTopic || c.isTopic,
          rawChannel: prev.rawChannel || c.rawChannel,
        });
      }
    }
  };

  const scorePool = (candidates: YtDirectVideoCandidate[]) =>
    candidates
      .map((cand) => {
        const rawChan = cand.rawChannel || (cand.isTopic ? `${cand.channel} - Topic` : cand.channel);
        // STRICT HARD REJECT: drop cover/remix/sped up/slowed/nightcore/8d/live/karaoke/เวอร์ชัน
        // unless present in the original track title.
        if (shouldHardRejectCandidate(cand.title, originalTitleBasis, rawChan)) {
          return { cand, score: -1000 };
        }

        let score = 0;
        const candCombined = `${cand.title} ${cand.channel}`;

        // Priority: YouTube Music Songs endpoint + official `- Topic` channel + matching artist
        if (cand.isMusicSong) score += 110;
        score += scoreOfficialChannelPriority(rawChan, targetArtist);

        if (targetArtist) {
          const artistMatchesChannel = artistsShareIdentity(cand.channel, targetArtist);
          const artistMatchesTitle = artistsShareIdentity(cand.title, targetArtist);
          const artistTokens = extractMatchTokens(targetArtist);
          const combinedNorm = normalizeForMatch(candCombined);
          const artistHits = artistTokens.filter((tk) => combinedNorm.includes(tk)).length;

          if (artistMatchesChannel || artistMatchesTitle) {
            score += 95;
          } else if (artistTokens.length > 0 && artistHits / artistTokens.length >= 0.6) {
            score += 70;
          } else if (!cand.isTopic) {
            score -= 180;
          } else {
            score -= 110;
          }
        }

        const nc = normalizeForMatch(cand.title);
        const ncClean = normalizeForMatch(cleanTrackTitle(cand.title));
        let bestTitleScore = -130;

        for (const alias of titleAliases) {
          const na = normalizeForMatch(alias);
          if (!na) continue;
          if (ncClean === na || nc === na) {
            bestTitleScore = Math.max(bestTitleScore, 95);
          } else if (na.length >= 2 && (nc.includes(na) || na.includes(ncClean))) {
            bestTitleScore = Math.max(bestTitleScore, 75);
          } else {
            const tTokens = extractMatchTokens(alias);
            if (tTokens.length > 0) {
              const hits = tTokens.filter((tk) => nc.includes(tk)).length;
              if (hits / tTokens.length >= 0.6) {
                bestTitleScore = Math.max(bestTitleScore, 50);
              }
            }
          }
        }
        if (titleAliases.length === 0) {
          const qTokens = extractMatchTokens(queryToSearch);
          const hits = qTokens.filter((tk) => normalizeForMatch(candCombined).includes(tk)).length;
          bestTitleScore = qTokens.length > 0 ? Math.round((hits / qTokens.length) * 80) : 20;
        }
        score += bestTitleScore;

        if (targetDuration > 0 && cand.duration > 0) {
          const diff = Math.abs(cand.duration - targetDuration);
          if (diff <= 6) score += 65;
          else if (diff <= 15) score += 35;
          else if (diff <= 30) score += 10;
          else if (diff > 55) score -= 120;
        }

        if (/\bofficial\s*(audio|lyric|visualizer|track)\b/i.test(cand.title)) score += 26;
        else if (/\bofficial\s*(mv|music\s*video)\b/i.test(cand.title)) score += 16;
        else if (/\blyrics?\b/i.test(cand.title)) score += 8;

        return { cand, score };
      })
      .filter((entry) => entry.score >= (targetArtist ? 45 : 30))
      .sort((a, b) => b.score - a.score);

  // ROUND 1: Official YouTube Music Songs filter + Piped music_songs (`${cleanTitle} ${artist}`, no forced "Official Audio")
  const round1Start = Date.now();
  const [ytmRound1, pipedRound1] = await Promise.all([
    searchYouTubeMusicSongs(round1Query, 10),
    searchPiped(round1Query, 6, originalTitleBasis),
  ]);
  addCandidates(ytmRound1);
  addCandidates(
    pipedRound1.map((p) => {
      const meta = p.videoId ? videoChannelMetaCache.get(p.videoId) : undefined;
      return {
        videoId: p.videoId || p.id.replace(/^piped:/, ''),
        title: p.title,
        channel: p.artist,
        rawChannel: meta?.rawChannel || p.artist,
        isTopic: meta?.isTopic ?? false,
        isMusicSong: true,
        duration: p.duration,
      };
    })
  );

  let scored = scorePool(Array.from(uniqueMap.values())).slice(0, 6);
  const round1Elapsed = Date.now() - round1Start;

  // ROUND 2: If not found or Round 1 took > 4s, search `${cleanTitle}` alone + alternate script + general YT fallback
  if (!scored.length || round1Elapsed > STREAM_ROUND_FALLBACK_MS) {
    const round2Queries = new Set<string>();
    if (strippedTitle && strippedTitle.toLowerCase() !== round1Query.toLowerCase()) {
      round2Queries.add(strippedTitle);
    }
    if (hasMixedScript) {
      round2Queries.add(nativeOnly);
      if (targetArtist) round2Queries.add(`${latinOnly} ${targetArtist}`.trim());
    }
    const r2Tasks: Array<Promise<YtDirectVideoCandidate[]>> = [
      searchYouTubeDirect(round1Query, 10),
    ];
    for (const rq of Array.from(round2Queries).slice(0, 2)) {
      r2Tasks.push(searchYouTubeMusicSongs(rq, 8));
      r2Tasks.push(
        searchPiped(rq, 5, originalTitleBasis).then((list) =>
          list.map((p) => {
            const meta = p.videoId ? videoChannelMetaCache.get(p.videoId) : undefined;
            return {
              videoId: p.videoId || p.id.replace(/^piped:/, ''),
              title: p.title,
              channel: p.artist,
              rawChannel: meta?.rawChannel || p.artist,
              isTopic: meta?.isTopic ?? false,
              isMusicSong: true,
              duration: p.duration,
            };
          })
        )
      );
    }
    const batches = await Promise.all(r2Tasks);
    for (const b of batches) addCandidates(b);
    scored = scorePool(Array.from(uniqueMap.values())).slice(0, 6);
  }

  if (!scored.length) return null;

  const embedResults = await Promise.all(
    scored.map(async (entry) => ({
      ...entry,
      embeddable: await checkYoutubeEmbeddable(entry.cand.videoId),
    }))
  );

  const playable = embedResults.filter((x) => x.embeddable).map((x) => x.cand);
  if (!playable.length) return null;

  return {
    videoId: playable[0].videoId,
    fallbackVideoIds: playable.slice(1, 5).map((c) => c.videoId),
    duration: playable[0].duration || targetDuration,
    title: targetTitle || cleanTrackTitle(playable[0].title),
    artist: targetArtist || playable[0].channel,
  };
}

async function resolvePipedOrInvidiousStream(videoId: string): Promise<{ url: string; mimeType: string } | null> {
  const pipedAttempts = PIPED_INSTANCES.slice(0, 3).map(async (base) => {
    const res = await fetch(`${base}/streams/${videoId}`, { signal: AbortSignal.timeout(STREAM_FETCH_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Piped HTTP ${res.status}`);
    const json = await res.json();
    const audioStreams: Array<{ url?: string; mimeType?: string; bitrate?: number }> = json?.audioStreams || [];
    const mp4 = audioStreams
      .filter((s) => s.url && s.mimeType?.includes('audio/mp4'))
      .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
    const best = mp4 || audioStreams.filter((s) => s.url).sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
    if (!best?.url) throw new Error('No audio streams');
    return { url: best.url, mimeType: best.mimeType || 'audio/mp4' };
  });

  const invidiousAttempts = INVIDIOUS_INSTANCES.slice(0, 3).map(async (base) => {
    const res = await fetch(`${base}/api/v1/videos/${videoId}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(STREAM_FETCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Invidious HTTP ${res.status}`);
    const json = await res.json();
    const formats: Array<{ url?: string; type?: string; bitrate?: string }> = json?.adaptiveFormats || [];
    const audio = formats
      .filter((f) => f.url && f.type?.startsWith('audio/'))
      .sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0));
    const mp4 = audio.find((f) => f.type?.includes('audio/mp4')) || audio[0];
    if (!mp4?.url) throw new Error('No audio formats');
    return { url: mp4.url, mimeType: mp4.type?.split(';')[0] || 'audio/mp4' };
  });

  try {
    return await Promise.any([...pipedAttempts, ...invidiousAttempts]);
  } catch {
    return null;
  }
}

function scoreStreamCandidate(
  candidate: TrackItem,
  targetArtist: string,
  targetTitle: string,
  targetDuration: number
): number {
  const chanMeta = candidate.videoId ? videoChannelMetaCache.get(candidate.videoId) : undefined;
  const rawChan = chanMeta?.rawChannel || candidate.artist;
  // STRICT HARD REJECT: cover / remix / sped up / slowed / nightcore / 8d / live / karaoke / เวอร์ชัน
  if (shouldHardRejectCandidate(candidate.title, targetTitle || '', rawChan)) {
    return -1000;
  }

  let score = candidate.source === 'saavn' ? 45 : candidate.source === 'audius' ? 12 : 8;
  score += scoreOfficialChannelPriority(rawChan, targetArtist);
  if (chanMeta?.isMusicSong) score += 45;

  if (targetArtist) {
    const artistMatches = artistsShareIdentity(candidate.artist, targetArtist);
    const normTitleCand = normalizeForMatch(candidate.title);
    const normTitleTarget = normalizeForMatch(targetTitle);
    const normArtistTarget = normalizeForMatch(targetArtist);
    const combinedInTitle =
      Boolean(normArtistTarget && normTitleTarget) &&
      normTitleCand.includes(normArtistTarget) &&
      normTitleCand.includes(normTitleTarget);

    if (artistMatches) {
      score += 120;
    } else if (combinedInTitle && candidate.source !== 'saavn') {
      score += 75;
    } else {
      // Strictly reject covers / wrong artists when canonical artist is known
      score -= 240;
    }
  }

  if (targetTitle) {
    const nt = normalizeForMatch(targetTitle);
    const baseNt = normalizeForMatch(stripParentheticalsForQuery(targetTitle));
    const nc = normalizeForMatch(candidate.title);
    if (nc === nt || (baseNt && nc === baseNt)) {
      score += 80;
    } else if ((nt && (nc.includes(nt) || nt.includes(nc))) || (baseNt && (nc.includes(baseNt) || baseNt.includes(nc)))) {
      score += 38;
    } else {
      const tokensT = (baseNt || nt).split(' ').filter((w) => w.length >= 2);
      const tokensC = new Set(nc.split(' ').filter(Boolean));
      const overlap = tokensT.filter((w) => tokensC.has(w)).length;
      if (tokensT.length > 0 && overlap / tokensT.length >= 0.7) {
        score += 18;
      } else {
        score -= 140;
      }
    }
  }

  if (targetDuration > 0 && candidate.duration > 0) {
    const diff = Math.abs(candidate.duration - targetDuration);
    if (diff <= 8) score += 45;
    else if (diff <= 18) score += 18;
    else if (diff > 35) score -= 110;
  }

  return score;
}

async function resolveStreamForTrack(
  id: string,
  fallbackQuery?: string
): Promise<{ url: string; mimeType: string; isHls?: boolean; resolvedFrom: string } | null> {
  const cached = streamCache.get(id);
  if (cached && Date.now() < cached.expiresAt) {
    return { url: cached.url, mimeType: cached.mimeType, isHls: cached.isHls, resolvedFrom: 'cache' };
  }

  const dedupKey = `${id}::${fallbackQuery || ''}`;
  const existingFlight = streamInFlight.get(dedupKey);
  if (existingFlight) {
    return existingFlight;
  }

  const work = (async (): Promise<{ url: string; mimeType: string; isHls?: boolean; resolvedFrom: string } | null> => {

  if (id.startsWith('saavn:')) {
    const rawId = id.replace('saavn:', '');
    for (const base of SAAVN_INSTANCES) {
      try {
        const endpoint = `${base}/songs?id=${encodeURIComponent(rawId)}`;
        const res = await fetch(endpoint, { signal: AbortSignal.timeout(4000) });
        if (!res.ok) continue;
        const json = await res.json();
        const item = json?.data?.[0];
        const dl = item?.downloadUrl || [];
        const best = dl[dl.length - 1];
        const url = best?.url || best?.link;
        if (url) {
          setBoundedCache(streamCache, id, { url, mimeType: 'audio/mp4', expiresAt: Date.now() + 6 * 60 * 60 * 1000 });
          return { url, mimeType: 'audio/mp4', resolvedFrom: 'saavn' };
        }
      } catch {
        // next
      }
    }
  }

  if (id.startsWith('audius:')) {
    const rawId = id.replace('audius:', '');
    const url = `${AUDIUS_HOSTS[0]}/v1/tracks/${encodeURIComponent(rawId)}/stream?app_name=HeavenMusic`;
    setBoundedCache(streamCache, id, { url, mimeType: 'audio/mpeg', expiresAt: Date.now() + 6 * 60 * 60 * 1000 });
    return { url, mimeType: 'audio/mpeg', resolvedFrom: 'audius' };
  }

  if (id.startsWith('sc:')) {
    const rawId = id.replace('sc:', '');
    const clientId = await getSoundCloudClientId();
    if (clientId) {
      const cachedTrans = streamCache.get(`${id}:transcoding`);
      let transcodingUrl = cachedTrans?.url;
      let mimeType = cachedTrans?.mimeType || 'audio/mp4';
      let isHls = Boolean(cachedTrans?.isHls);

      if (!transcodingUrl) {
        try {
          const trackRes = await fetch(`https://api-v2.soundcloud.com/tracks/${encodeURIComponent(rawId)}?client_id=${clientId}`, {
            signal: AbortSignal.timeout(4000),
          });
          if (trackRes.ok) {
            const t = await trackRes.json();
            const picked = pickBestSoundCloudTranscoding(t.media?.transcodings || []);
            if (picked) {
              transcodingUrl = `${picked.url}?client_id=${clientId}`;
              mimeType = picked.mimeType;
              isHls = picked.protocol === 'hls';
            }
          }
        } catch {
          // ignore
        }
      }
      if (transcodingUrl) {
        try {
          const res = await fetch(transcodingUrl, { signal: AbortSignal.timeout(4000) });
          if (res.ok) {
            const json = await res.json();
            if (json?.url) {
              setBoundedCache(streamCache, id, {
                url: json.url,
                mimeType,
                isHls,
                expiresAt: Date.now() + 15 * 60 * 1000,
              });
              return { url: json.url, mimeType, isHls, resolvedFrom: isHls ? 'soundcloud-hls' : 'soundcloud' };
            }
          }
        } catch {
          // fallback
        }
      }
    }
  }

  if (id.startsWith('piped:')) {
    const videoId = id.replace('piped:', '');
    const pipedRes = await resolvePipedOrInvidiousStream(videoId);
    if (pipedRes) {
      setBoundedCache(streamCache, id, { ...pipedRes, expiresAt: Date.now() + 20 * 60 * 1000 });
      return { ...pipedRes, resolvedFrom: 'piped' };
    }
  }

  // Fallback query resolution (also powers id="resolve:..." & rescues stale saavn:/piped: ids via fallbackQuery)
  let targetArtist = '';
  let targetTitle = '';
  let targetDuration = 0;
  let queryToResolve = fallbackQuery || '';

  if (id.startsWith('resolve:')) {
    const rawPayload = id.slice('resolve:'.length);
    if (rawPayload.includes('|')) {
      const [aPart, tPart, dPart] = rawPayload.split('|');
      targetArtist = decodeURIComponent(aPart || '');
      targetTitle = decodeURIComponent(tPart || '');
      targetDuration = Number(dPart || 0) || 0;
      if (!queryToResolve) queryToResolve = `${targetArtist} ${targetTitle}`.trim();
    } else {
      const decoded = decodeURIComponent(rawPayload);
      if (!queryToResolve) queryToResolve = decoded;
    }
  } else if (id.startsWith('itunes:')) {
    const rawItunesId = id.slice('itunes:'.length).trim();
    if (/^\d+$/.test(rawItunesId)) {
      try {
        const lkRes = await fetch(`https://itunes.apple.com/lookup?id=${rawItunesId}&country=us`, {
          signal: AbortSignal.timeout(3500),
        });
        if (lkRes.ok) {
          const lkJson = (await lkRes.json()) as {
            results?: Array<{ trackName?: string; artistName?: string; trackTimeMillis?: number }>;
          };
          const first = lkJson.results?.[0];
          if (first?.trackName) targetTitle = cleanTrackTitle(first.trackName);
          if (first?.artistName) targetArtist = first.artistName;
          if (first?.trackTimeMillis) targetDuration = Math.round(first.trackTimeMillis / 1000);
          if (targetArtist && targetTitle) queryToResolve = `${targetArtist} ${targetTitle}`;
        }
      } catch {
        // ignore lookup failure, fallbackQuery still runs
      }
    }
  }

  if (queryToResolve) {
    const primaryQuery = queryToResolve;
    const strippedTitle = targetTitle ? stripParentheticalsForQuery(targetTitle) : stripParentheticalsForQuery(primaryQuery);
    const cleanQuery = strippedTitle && targetArtist ? `${strippedTitle} ${targetArtist}`.trim() : strippedTitle || primaryQuery;

    // Extract bilingual script variants (e.g. "新時代 New Genesis" -> ["New Genesis", "新時代"])
    const titleSeed = strippedTitle || targetTitle || primaryQuery;
    const latinOnlyTitle = titleSeed.replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
    const nativeOnlyTitle = titleSeed.replace(/[a-zA-Z0-9\s\-_.,!?()[\]'"/]+/g, ' ').replace(/\s+/g, ' ').trim();
    const hasMixedScript = Boolean(latinOnlyTitle.length >= 2 && nativeOnlyTitle.length >= 1 && latinOnlyTitle !== titleSeed);

    const titleAliases: string[] = [targetTitle || primaryQuery];
    if (strippedTitle && strippedTitle !== titleAliases[0]) titleAliases.push(strippedTitle);
    if (hasMixedScript) {
      titleAliases.push(latinOnlyTitle, nativeOnlyTitle);
    }

    // Fetch authentic duration from iTunes if unknown so wrong covers/clips fail duration guard
    const itunesAnchorPromise =
      targetDuration <= 0 ? searchItunesSongsMeta(cleanQuery) : Promise.resolve([] as ItunesSongMeta[]);

    const round1Start = Date.now();
    const [saavnTracks, scTracks, audiusTracks, itunesAnchors] = await Promise.all([
      searchSaavn(cleanQuery, 10),
      searchSoundCloud(cleanQuery, 10),
      searchAudius(cleanQuery, 4),
      itunesAnchorPromise,
    ]);
    const round1Elapsed = Date.now() - round1Start;

    if (targetDuration <= 0 && itunesAnchors.length > 0) {
      const anchor =
        (targetArtist && targetTitle ? findMatchingItunesMeta({ title: targetTitle, artist: targetArtist }, itunesAnchors) : undefined) ||
        itunesAnchors[0];
      if (anchor?.duration) targetDuration = anchor.duration;
      if (!targetArtist && anchor?.artist) targetArtist = anchor.artist;
      if (!targetTitle && anchor?.title) {
        targetTitle = anchor.title;
        titleAliases.push(anchor.title);
      }
    }

    let poolRaw = [...saavnTracks, ...scTracks, ...audiusTracks];
    const scoreCandidates = (items: TrackItem[], aliases: string[] = titleAliases) =>
      items
        .filter((t) => t.id !== id)
        .map((candidate) => ({
          candidate,
          score: Math.max(...aliases.map((al) => scoreStreamCandidate(candidate, targetArtist, al, targetDuration))),
        }))
        .sort((a, b) => b.score - a.score);

    let ranked = scoreCandidates(poolRaw);
    const minAcceptableScore = targetArtist ? 55 : 20;

    // Pass 2: if Round 1 returned no clean hit or exceeded 4s, retry with `${cleanTitle}` alone / primaryQuery / script variants
    if (!ranked.length || ranked[0].score < minAcceptableScore || round1Elapsed > STREAM_ROUND_FALLBACK_MS) {
      const altQueries = new Set<string>();
      if (strippedTitle && strippedTitle.toLowerCase() !== cleanQuery.toLowerCase()) altQueries.add(strippedTitle);
      if (primaryQuery && primaryQuery !== cleanQuery) altQueries.add(primaryQuery);
      if (hasMixedScript) {
        altQueries.add(targetArtist ? `${latinOnlyTitle} ${targetArtist}`.trim() : latinOnlyTitle);
        altQueries.add(targetArtist ? `${nativeOnlyTitle} ${targetArtist}`.trim() : nativeOnlyTitle);
      }
      if (altQueries.size > 0) {
        const extraBatches = await Promise.all(
          Array.from(altQueries).slice(0, 3).map((aq) => Promise.all([searchSaavn(aq, 8), searchSoundCloud(aq, 8)]))
        );
        for (const [sv, sc] of extraBatches) {
          poolRaw.push(...sv, ...sc);
        }
        ranked = scoreCandidates(poolRaw);
      }
    }

    // Pass 3: if still empty for non-Latin songs (e.g. J-Pop/K-Pop title in native script only), discover international title alias via Piped Music / iTunes US
    if ((!ranked.length || ranked[0].score < minAcceptableScore) && /[^\x00-\x7F]/.test(titleSeed)) {
      const [pipedMeta, itunesUs] = await Promise.all([
        searchPiped(cleanQuery || primaryQuery, 3, targetTitle || primaryQuery),
        fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(cleanQuery || primaryQuery)}&entity=song&limit=3&country=us`,
          { signal: AbortSignal.timeout(3500) }
        )
          .then((r) => (r.ok ? (r.json() as Promise<{ results?: Array<{ trackName?: string; artistName?: string }> }>) : null))
          .catch(() => null),
      ]);

      const intlAliases = new Set<string>();
      for (const r of itunesUs?.results || []) {
        if (r.trackName && (!targetArtist || artistsShareIdentity(r.artistName || '', targetArtist))) {
          const clean = stripParentheticalsForQuery(r.trackName);
          if (clean) intlAliases.add(clean);
        }
      }
      for (const pm of pipedMeta) {
        const latinChunk = cleanTrackTitle(pm.title).replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
        if (latinChunk.length >= 3) intlAliases.add(stripParentheticalsForQuery(latinChunk));
      }

      const newAliases = Array.from(intlAliases).filter(Boolean).slice(0, 2);
      if (newAliases.length > 0) {
        for (const na of newAliases) titleAliases.push(na);
        const intlBatches = await Promise.all(
          newAliases.map((na) => {
            const qIntl = targetArtist ? `${targetArtist} ${na}` : na;
            return Promise.all([searchSaavn(qIntl, 6), searchSoundCloud(qIntl, 6)]);
          })
        );
        for (const [sv, sc] of intlBatches) {
          poolRaw.push(...sv, ...sc);
        }
        ranked = scoreCandidates(poolRaw, titleAliases);
      }
    }

    // Strict zero-wrong-song policy: NEVER fall back to mismatched cover/random tracks
    const viable = ranked.filter((c) => c.score >= minAcceptableScore);
    for (const { candidate } of viable) {
      const resolved = await resolveStreamForTrack(candidate.id);
      if (resolved) {
        setBoundedCache(streamCache, id, {
          url: resolved.url,
          mimeType: resolved.mimeType,
          isHls: resolved.isHls,
          expiresAt: Date.now() + 15 * 60 * 1000,
        });
        return { ...resolved, resolvedFrom: `original:${candidate.source}` };
      }
    }

    // Strictly scored YouTube Music (Piped filter=music_songs) fallback for catalog tracks absent from Saavn/SC
    const originalTitleHint = targetTitle || primaryQuery;
    let pipedCandidates = await searchPiped(cleanQuery || primaryQuery, 5, originalTitleHint);
    if (!pipedCandidates.length && strippedTitle && strippedTitle.toLowerCase() !== cleanQuery.toLowerCase()) {
      pipedCandidates = await searchPiped(strippedTitle, 5, originalTitleHint);
    }
    const scoredPiped = scoreCandidates(pipedCandidates).filter((c) => c.score >= minAcceptableScore);
    for (const { candidate } of scoredPiped) {
      const resolved = await resolveStreamForTrack(candidate.id);
      if (resolved) {
        setBoundedCache(streamCache, id, {
          url: resolved.url,
          mimeType: resolved.mimeType,
          isHls: resolved.isHls,
          expiresAt: Date.now() + 15 * 60 * 1000,
        });
        return { ...resolved, resolvedFrom: 'original:piped' };
      }
    }
  }

  return null;
  })().finally(() => {
    streamInFlight.delete(dedupKey);
  });

  streamInFlight.set(dedupKey, work);
  return work;
}

// --- High-Accuracy Lyrics Parser (Apple TTML / Enhanced LRC + Backing Vocals) ---
function parseTimeTag(tag: string): number {
  const m = tag.match(/(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?/);
  if (!m) return 0;
  const mins = Number(m[1]);
  const secs = Number(m[2]);
  const fracStr = m[3] || '0';
  const frac = Number(fracStr) / (fracStr.length === 3 ? 1000 : fracStr.length === 2 ? 100 : 10);
  return mins * 60 + secs + frac;
}

function stripBackingParensText(text: string): string {
  return text.trim().replace(/^[(\uFF08]+\s*/, '').replace(/\s*[)\uFF09]+$/, '').trim();
}

function stripBackingParensWords(words: LyricWord[]): LyricWord[] {
  return words
    .map((w, idx) => {
      let t = w.text;
      if (idx === 0) t = t.replace(/^[(\uFF08]+\s*/, '');
      if (idx === words.length - 1) t = t.replace(/\s*[)\uFF09]+$/, '');
      if (/^[(\uFF08)\uFF09]+$/.test(t.trim())) t = '';
      return { ...w, text: t };
    })
    .filter((w) => w.text.length > 0);
}

function buildLineWithBackingVocals(
  rawText: string,
  lineStart: number,
  lineEnd: number
): { line: LyricLine; hasEnhancedWords: boolean } {
  const enhancedTagRegex = /<(\d{1,2}:\d{2}(?:[.:]\d{1,3})?)>\s*([^<]+)/g;
  const enhancedMatches = [...rawText.matchAll(enhancedTagRegex)];

  if (enhancedMatches.length > 0) {
    const words: LyricWord[] = [];
    for (let i = 0; i < enhancedMatches.length; i++) {
      const start = parseTimeTag(enhancedMatches[i][1]);
      const text = enhancedMatches[i][2].trim();
      if (!text) continue;
      const nextStart = i + 1 < enhancedMatches.length ? parseTimeTag(enhancedMatches[i + 1][1]) : lineEnd;
      const end = Math.max(start + 0.15, Math.min(lineEnd, nextStart));
      words.push({ text, start, end });
    }
    return {
      line: {
        start: lineStart,
        end: lineEnd,
        text: words.map((w) => w.text).join(' '),
        words,
      },
      hasEnhancedWords: words.length > 0,
    };
  }

  const cleanAll = rawText.replace(/<[^>]+>/g, '').trim();

  if (/^\([^)]{2,80}\)$/.test(cleanAll) || /^bg:\s*/i.test(cleanAll)) {
    const backing = stripBackingParensText(cleanAll.replace(/^bg:\s*/i, ''));
    return {
      line: {
        start: lineStart,
        end: lineEnd,
        text: backing,
        words: [],
        isBackingOnly: true,
      },
      hasEnhancedWords: false,
    };
  }

  const splitMatch = cleanAll.match(/^(.+?)\s*(\([^)]{2,60}\))$/);
  if (splitMatch && splitMatch[1].trim().length >= 3) {
    const mainText = splitMatch[1].trim();
    const backingText = stripBackingParensText(splitMatch[2]);

    return {
      line: {
        start: lineStart,
        end: lineEnd,
        text: mainText,
        words: [],
        backingText,
        backingWords: [],
      },
      hasEnhancedWords: false,
    };
  }

  return {
    line: {
      start: lineStart,
      end: lineEnd,
      text: cleanAll,
      words: [],
    },
    hasEnhancedWords: false,
  };
}

function parseLrc(lrcContent: string, totalDuration: number): { lines: LyricLine[]; hasEnhancedWords: boolean } {
  const rawLines = lrcContent.split(/\r?\n/);
  const parsed: Array<{ start: number; rawText: string }> = [];

  for (const line of rawLines) {
    const match = line.match(/^\[(\d{1,2}:\d{2}(?:[.:]\d{1,3})?)\]\s*(.*)$/);
    if (!match) continue;
    parsed.push({ start: parseTimeTag(match[1]), rawText: match[2].trim() });
  }
  parsed.sort((a, b) => a.start - b.start);

  const lines: LyricLine[] = [];
  let hasEnhancedWords = false;
  for (let i = 0; i < parsed.length; i++) {
    const current = parsed[i];
    const nextStart =
      i + 1 < parsed.length ? parsed[i + 1].start : Math.max(current.start + 5, totalDuration || current.start + 6);
    const end = Math.max(current.start + 0.5, nextStart);

    if (!current.rawText) {
      if (end - current.start >= 4) {
        lines.push({ start: current.start, end, text: '•••', words: [], isInstrumental: true });
      }
      continue;
    }

    const built = buildLineWithBackingVocals(current.rawText, current.start, end);
    if (built.hasEnhancedWords) hasEnhancedWords = true;
    lines.push(built.line);
  }

  return { lines: injectInstrumentalGaps(lines), hasEnhancedWords };
}

function injectInstrumentalGaps(rawLines: LyricLine[]): LyricLine[] {
  if (!rawLines.length) return rawLines;
  const sorted = [...rawLines].sort((a, b) => a.start - b.start);
  const result: LyricLine[] = [];

  const first = sorted[0];
  if (!first.isInstrumental && first.start >= 3.0) {
    result.push({
      start: 0,
      end: first.start,
      text: '•••',
      words: [],
      isInstrumental: true,
    });
  }

  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    if (cur.isInstrumental && result.length > 0 && result[result.length - 1].isInstrumental) {
      // Merge consecutive instrumental markers
      result[result.length - 1].end = Math.max(result[result.length - 1].end, cur.end);
      continue;
    }

    result.push(cur);

    if (i + 1 < sorted.length) {
      const next = sorted[i + 1];
      const gapStart = cur.end;
      const gap = next.start - gapStart;
      if (!cur.isInstrumental && !next.isInstrumental && gap >= 4.5) {
        const markerStart = Math.min(gapStart + 0.18, next.start - 3.6);
        result.push({
          start: markerStart,
          end: next.start,
          text: '•••',
          words: [],
          isInstrumental: true,
        });
      }
    }
  }

  return result;
}

interface LrcLibRecord {
  trackName?: string;
  artistName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

function scoreLyricsCandidate(rec: LrcLibRecord, targetTitle: string, targetArtist: string, duration: number): number {
  const rawRecTitle = (rec.trackName || '').trim();
  const strippedArtistSuffix = rawRecTitle.replace(/\s*[-–]\s*[^-–]+$/, '').trim();
  const normRecTitle = normalizeForMatch(rawRecTitle);
  const normRecStripped = normalizeForMatch(strippedArtistSuffix);
  const normTargetTitle = normalizeForMatch(targetTitle);
  const normRecArtist = normalizeForMatch(rec.artistName || '');
  const normTargetArtist = normalizeForMatch(targetArtist);

  let score = 0;
  if (normRecTitle && normTargetTitle) {
    if (normRecTitle === normTargetTitle || normRecStripped === normTargetTitle) {
      score += 70;
    } else if (
      (normTargetTitle.length >= 2 && (normRecTitle.includes(normTargetTitle) || normRecStripped.includes(normTargetTitle))) ||
      (normRecStripped.length >= 3 && normTargetTitle.includes(normRecStripped))
    ) {
      score += 36;
    } else {
      const tokensT = normTargetTitle.split(' ').filter((w) => w.length >= 2);
      const tokensR = new Set(normRecStripped.split(' ').filter(Boolean));
      const overlap = tokensT.filter((w) => tokensR.has(w)).length;
      if (tokensT.length >= 2 && overlap / tokensT.length >= 0.7) {
        score += 20;
      } else {
        // Never allow artist + syncedLyrics bonus to override a completely mismatched song title
        return -200;
      }
    }
  }

  if (normRecArtist && normTargetArtist) {
    if (normRecArtist === normTargetArtist || artistsShareIdentity(rec.artistName || '', targetArtist)) score += 50;
    else score -= 35;
  }

  if (duration && rec.duration) {
    const diff = Math.abs(rec.duration - duration);
    if (diff <= 4) score += 30;
    else if (diff <= 10) score += 12;
    else if (diff > 25) score -= 45;
  }

  if (rec.syncedLyrics) score += 45;
  return score;
}

// --- Real Apple Music TTML (amll-ttml-db) & LyricsPlus Word-by-Word Providers ---
interface AmllIndexEntry {
  title: string;
  artists: string[];
  file: string;
}

let amllIndexCache: { byTitle: Map<string, AmllIndexEntry[]>; expiresAt: number } | null = null;

async function getAmllIndex(): Promise<Map<string, AmllIndexEntry[]>> {
  if (amllIndexCache && Date.now() < amllIndexCache.expiresAt) {
    return amllIndexCache.byTitle;
  }
  try {
    const res = await fetch(
      'https://raw.githubusercontent.com/Steve-xmh/amll-ttml-db/main/metadata/raw-lyrics-index.jsonl',
      { signal: AbortSignal.timeout(6000) }
    );
    if (!res.ok) return new Map();
    const raw = await res.text();
    const byTitle = new Map<string, AmllIndexEntry[]>();
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line) as { metadata?: Array<[string, string[]]>; rawLyricFile?: string };
        if (!parsed.rawLyricFile || !parsed.metadata) continue;
        let title = '';
        let artists: string[] = [];
        for (const [k, vals] of parsed.metadata) {
          if (k === 'musicName' && vals?.[0]) title = vals[0];
          else if (k === 'artists' && Array.isArray(vals)) artists = vals;
        }
        if (!title || !artists.length) continue;
        const key = normalizeForMatch(title);
        if (!key) continue;
        const arr = byTitle.get(key) || [];
        arr.push({ title, artists, file: parsed.rawLyricFile });
        byTitle.set(key, arr);
      } catch {
        // skip malformed line
      }
    }
    amllIndexCache = { byTitle, expiresAt: Date.now() + 6 * 60 * 60 * 1000 };
    return byTitle;
  } catch {
    return new Map();
  }
}

function parseTtmlTimestamp(tag: string): number {
  const clean = tag.trim();
  const parts = clean.split(':');
  if (parts.length === 3) {
    return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
  }
  if (parts.length === 2) {
    return Number(parts[0]) * 60 + Number(parts[1]);
  }
  return Number(clean) || 0;
}

function stripRoleSpans(xml: string, roles: string[]): string {
  let out = xml;
  for (const role of roles) {
    const openRegex = new RegExp(`<span\\b[^>]*ttm:role=["']${role}["'][^>]*>`, 'i');
    while (true) {
      const m = openRegex.exec(out);
      if (!m) break;
      const start = m.index;
      let cursor = start + m[0].length;
      let depth = 1;
      while (depth > 0 && cursor < out.length) {
        const nextOpen = out.indexOf('<span', cursor);
        const nextClose = out.indexOf('</span>', cursor);
        if (nextClose === -1) {
          cursor = out.length;
          break;
        }
        if (nextOpen !== -1 && nextOpen < nextClose) {
          depth++;
          cursor = nextOpen + 5;
        } else {
          depth--;
          cursor = nextClose + 7;
        }
      }
      out = out.slice(0, start) + out.slice(cursor);
    }
  }
  return out;
}

function extractBgRoleBlock(xml: string): { mainXml: string; bgXml: string } {
  const openRegex = /<span\b[^>]*ttm:role=["']x-bg["'][^>]*>/i;
  const m = openRegex.exec(xml);
  if (!m) return { mainXml: xml, bgXml: '' };
  const start = m.index;
  const innerStart = start + m[0].length;
  let cursor = innerStart;
  let depth = 1;
  while (depth > 0 && cursor < xml.length) {
    const nextOpen = xml.indexOf('<span', cursor);
    const nextClose = xml.indexOf('</span>', cursor);
    if (nextClose === -1) {
      cursor = xml.length;
      break;
    }
    if (nextOpen !== -1 && nextOpen < nextClose) {
      depth++;
      cursor = nextOpen + 5;
    } else {
      depth--;
      cursor = nextClose + 7;
    }
  }
  const innerEnd = Math.max(innerStart, cursor - 7);
  const bgXml = xml.slice(innerStart, innerEnd);
  const mainXml = xml.slice(0, start) + xml.slice(cursor);
  return { mainXml, bgXml };
}

function parseTtmlSpanTokens(fragment: string): LyricWord[] {
  const words: LyricWord[] = [];
  const spanRegex = /<span\b([^>]*)>([\s\S]*?)<\/span>/gi;
  let match: RegExpExecArray | null;
  while ((match = spanRegex.exec(fragment)) !== null) {
    const attrs = match[1];
    const beginM = attrs.match(/begin=["']([^"']+)["']/i);
    const endM = attrs.match(/end=["']([^"']+)["']/i);
    if (!beginM || !endM) continue;
    const rawInner = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ''));
    const text = rawInner.trim();
    if (!text) continue;
    if (/^\s/.test(rawInner) && words.length > 0) {
      words[words.length - 1].spaceAfter = true;
    }
    const afterChar = fragment[match.index + match[0].length] || '';
    const spaceAfter = /\s$/.test(rawInner) || /^\s/.test(afterChar);
    const start = parseTtmlTimestamp(beginM[1]);
    const end = Math.max(start + 0.06, parseTtmlTimestamp(endM[1]));
    words.push({ text, start, end, spaceAfter });
  }
  return words;
}

function joinTokensToText(words: LyricWord[]): string {
  return words.map((w, i) => (w.spaceAfter !== false && i < words.length - 1 ? `${w.text} ` : w.text)).join('');
}

function parseAppleTtml(ttmlXml: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const pRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  let match: RegExpExecArray | null;

  while ((match = pRegex.exec(ttmlXml)) !== null) {
    const attrs = match[1];
    const beginM = attrs.match(/begin=["']([^"']+)["']/i);
    const endM = attrs.match(/end=["']([^"']+)["']/i);
    if (!beginM || !endM) continue;

    const lineStart = parseTtmlTimestamp(beginM[1]);
    let lineEnd = Math.max(lineStart + 0.3, parseTtmlTimestamp(endM[1]));

    const cleaned = stripRoleSpans(match[2], ['x-translation', 'x-roman', 'x-trans']);
    const { mainXml, bgXml } = extractBgRoleBlock(cleaned);
    const mainWords = parseTtmlSpanTokens(mainXml);
    const bgWords = bgXml ? stripBackingParensWords(parseTtmlSpanTokens(bgXml)) : [];

    if (!mainWords.length && !bgWords.length) continue;

    if (bgWords.length) {
      const lastBgEnd = bgWords[bgWords.length - 1].end;
      if (lastBgEnd > lineEnd) lineEnd = lastBgEnd;
    }

    if (!mainWords.length && bgWords.length) {
      lines.push({
        start: lineStart,
        end: lineEnd,
        text: joinTokensToText(bgWords),
        words: bgWords,
        isBackingOnly: true,
      });
    } else {
      lines.push({
        start: lineStart,
        end: lineEnd,
        text: joinTokensToText(mainWords),
        words: mainWords,
        ...(bgWords.length
          ? {
              backingText: joinTokensToText(bgWords),
              backingWords: bgWords,
            }
          : {}),
      });
    }
  }

  lines.sort((a, b) => a.start - b.start);
  return injectInstrumentalGaps(lines);
}

async function fetchAmllTtmlLyrics(cleanTitle: string, cleanArtist: string): Promise<LyricsResponse | null> {
  try {
    const index = await getAmllIndex();
    const candidates = index.get(normalizeForMatch(cleanTitle)) || [];
    const matched = candidates.find((c) => c.artists.some((a) => artistsShareIdentity(a, cleanArtist)));
    if (!matched) return null;

    const xml = await fetch(
      `https://raw.githubusercontent.com/Steve-xmh/amll-ttml-db/main/raw-lyrics/${encodeURIComponent(matched.file)}`,
      { signal: AbortSignal.timeout(4500) }
    ).then((r) => (r.ok ? r.text() : ''));
    if (!xml) return null;

    const lines = parseAppleTtml(xml);
    if (!lines.length) return null;
    return { mode: 'word', source: 'Apple TTML', lines };
  } catch {
    return null;
  }
}

async function fetchLyricsPlusWordLyrics(
  cleanTitle: string,
  cleanArtist: string,
  duration: number
): Promise<LyricsResponse | null> {
  try {
    const url = `https://lyricsplus.binimum.org/v2/lyrics/get?title=${encodeURIComponent(
      cleanTitle
    )}&artist=${encodeURIComponent(cleanArtist)}${duration ? `&duration=${Math.round(duration)}` : ''}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'HeavenMusicPWA/3.0' },
      signal: AbortSignal.timeout(4800),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      type?: string;
      metadata?: { source?: string; title?: string; durationMs?: number };
      lyrics?: Array<{
        time: number;
        duration: number;
        text: string;
        syllabus?: Array<{ time: number; duration: number; text: string; isBackground?: boolean }>;
      }>;
    };

    if (!data?.lyrics?.length) return null;
    const metaTitle = (data.metadata?.title || '').toLowerCase();
    const qLower = cleanTitle.toLowerCase();
    if (
      (/\b(slowed|sped\s*up|nightcore|remix)\b/i.test(metaTitle) &&
        !/\b(slowed|sped\s*up|nightcore|remix)\b/i.test(qLower))
    ) {
      return null;
    }

    const lines: LyricLine[] = [];
    for (let i = 0; i < data.lyrics.length; i++) {
      const rawLine = data.lyrics[i];
      const start = (Number(rawLine.time) || 0) / 1000;
      let end = start + Math.max(0.4, (Number(rawLine.duration) || 1500) / 1000);
      const sylls = rawLine.syllabus || [];

      if (sylls.length > 0) {
        const mainWords: LyricWord[] = [];
        const bgWords: LyricWord[] = [];

        for (const s of sylls) {
          const rawS = s.text || '';
          const text = rawS.trim();
          if (!text) continue;
          const targetArr = s.isBackground ? bgWords : mainWords;
          if (/^\s/.test(rawS) && targetArr.length > 0) {
            targetArr[targetArr.length - 1].spaceAfter = true;
          }
          const sStart = (Number(s.time) || 0) / 1000;
          const sEnd = Math.max(sStart + 0.06, sStart + Math.max(80, Number(s.duration) || 150) / 1000);
          targetArr.push({
            text,
            start: sStart,
            end: sEnd,
            spaceAfter: /\s$/.test(rawS),
          });
        }

        const cleanBgWords = stripBackingParensWords(bgWords);
        if (cleanBgWords.length) {
          const maxBg = cleanBgWords[cleanBgWords.length - 1].end;
          if (maxBg > end) end = maxBg;
        }

        if (!mainWords.length && cleanBgWords.length) {
          lines.push({
            start,
            end,
            text: joinTokensToText(cleanBgWords),
            words: cleanBgWords,
            isBackingOnly: true,
          });
        } else if (mainWords.length) {
          lines.push({
            start,
            end,
            text: joinTokensToText(mainWords),
            words: mainWords,
            ...(cleanBgWords.length
              ? {
                  backingText: joinTokensToText(cleanBgWords),
                  backingWords: cleanBgWords,
                }
              : {}),
          });
        }
      } else if (rawLine.text?.trim()) {
        lines.push(buildLineWithBackingVocals(rawLine.text.trim(), start, end).line);
      }
    }

    if (!lines.length) return null;
    const processedLines = injectInstrumentalGaps(lines);
    const hasRealWordSync = processedLines.some((l) => l.words.length > 0);
    return {
      mode: hasRealWordSync ? 'word' : 'line',
      source: data.metadata?.source || 'LyricsPlus',
      lines: processedLines,
    };
  } catch {
    return null;
  }
}

function parseNetEaseYrc(yrcText: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const rawLine of yrcText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('{')) continue;
    const m = trimmed.match(/^\[(\d+),(\d+)\](.*)$/);
    if (!m) continue;

    const lineStart = Number(m[1]) / 1000;
    const lineDur = Math.max(300, Number(m[2])) / 1000;
    const lineEnd = lineStart + lineDur;
    const wordRegex = /\((\d+),(\d+),\d+\)([^(]+)/g;
    const words: LyricWord[] = [];
    let wm: RegExpExecArray | null;
    while ((wm = wordRegex.exec(m[3])) !== null) {
      const rawWord = wm[3];
      const text = rawWord.trim();
      if (!text) continue;
      if (/^\s/.test(rawWord) && words.length > 0) {
        words[words.length - 1].spaceAfter = true;
      }
      const wStart = Number(wm[1]) / 1000;
      const wEnd = Math.max(wStart + 0.06, wStart + Math.max(60, Number(wm[2])) / 1000);
      words.push({
        text,
        start: wStart,
        end: wEnd,
        spaceAfter: /\s$/.test(rawWord),
      });
    }
    if (!words.length) continue;
    const fullText = joinTokensToText(words).trim();
    if (!fullText || /^(作词|作曲|编曲|制作人|混音|录音|母带|Lyricist|Composer|Producer|Arranger)\s*[:：]/i.test(fullText)) {
      continue;
    }
    lines.push({
      start: lineStart,
      end: Math.max(lineEnd, words[words.length - 1].end),
      text: fullText,
      words,
    });
  }
  return injectInstrumentalGaps(lines);
}

async function fetchNetEaseLyrics(
  cleanTitle: string,
  cleanArtist: string,
  duration: number,
  candidateOffset = 0
): Promise<LyricsResponse | null> {
  try {
    const query = `${cleanTitle} ${cleanArtist}`.trim();
    const searchUrl = `https://music.163.com/api/cloudsearch/pc?s=${encodeURIComponent(query)}&type=1&limit=8`;
    const searchRes = await fetch(searchUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://music.163.com/' },
      signal: AbortSignal.timeout(3800),
    });
    if (!searchRes.ok) return null;
    const searchJson = (await searchRes.json()) as {
      result?: { songs?: Array<{ id?: number; name?: string; dt?: number; ar?: Array<{ name?: string }> }> };
    };
    const songs = searchJson.result?.songs || [];
    if (!songs.length) return null;

    const scored = songs
      .map((s) => ({
        song: s,
        score: scoreLyricsCandidate(
          {
            trackName: s.name || '',
            artistName: s.ar?.map((a) => a.name).filter(Boolean).join(', ') || '',
            duration: s.dt ? Math.round(s.dt / 1000) : 0,
            syncedLyrics: '1',
          },
          cleanTitle,
          cleanArtist,
          duration
        ),
      }))
      .filter((x) => x.score >= 55 && x.song.id)
      .sort((a, b) => b.score - a.score);

    const best = scored[candidateOffset % Math.max(1, scored.length)]?.song;
    if (!best?.id) return null;

    const lyricRes = await fetch(`https://music.163.com/api/song/lyric?id=${best.id}&lv=1&yv=1&tv=-1`, {
      headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://music.163.com/' },
      signal: AbortSignal.timeout(3800),
    });
    if (!lyricRes.ok) return null;
    const lyricJson = (await lyricRes.json()) as {
      yrc?: { lyric?: string };
      lrc?: { lyric?: string };
    };

    if (lyricJson.yrc?.lyric) {
      const yrcLines = parseNetEaseYrc(lyricJson.yrc.lyric);
      if (yrcLines.length >= 3) {
        return { mode: 'word', source: 'NetEase YRC', lines: yrcLines };
      }
    }

    if (lyricJson.lrc?.lyric) {
      // Strip NetEase header credit lines & inline JSON lines before parsing LRC
      const cleanedLrc = lyricJson.lrc.lyric
        .split(/\r?\n/)
        .filter((l) => !/^\s*\{/.test(l) && !/\]\s*(作词|作曲|编曲|制作人|混音|Lyricist|Composer|Producer)\s*[:：]/i.test(l))
        .join('\n');
      const parsed = parseLrc(cleanedLrc, duration);
      if (parsed.lines.length >= 2) {
        return {
          mode: parsed.hasEnhancedWords ? 'word' : 'line',
          source: 'NetEase',
          lines: parsed.lines,
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchLyricsOvhLyrics(cleanTitle: string, cleanArtist: string): Promise<LyricsResponse | null> {
  if (!cleanTitle || !cleanArtist) return null;
  try {
    const res = await fetch(
      `https://api.lyrics.ovh/v1/${encodeURIComponent(cleanArtist)}/${encodeURIComponent(cleanTitle)}`,
      { signal: AbortSignal.timeout(3500) }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { lyrics?: string };
    const raw = (json.lyrics || '').trim();
    if (!raw) return null;
    const plainLines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !/^Paroles de la chanson/i.test(l));
    if (!plainLines.length) return null;
    return {
      mode: 'plain',
      source: 'Lyrics.ovh',
      lines: plainLines.map((text, idx) => ({ start: idx * 3, end: (idx + 1) * 3, text, words: [] })),
      plainText: plainLines.join('\n'),
    };
  } catch {
    return null;
  }
}

async function fetchLyrics(
  title: string,
  artist: string,
  duration: number,
  altIndex = 0,
  customQuery = ''
): Promise<LyricsResponse> {
  const effectiveTitle = customQuery ? cleanTrackTitle(customQuery) : cleanTrackTitle(title);
  const strippedTitle = stripParentheticalsForQuery(effectiveTitle) || effectiveTitle;
  const cleanArtist = customQuery ? '' : artist.split(/,|feat\.|ft\.|&/i)[0].trim();
  const safeAlt = Math.max(0, Math.min(8, Math.floor(Number(altIndex) || 0)));
  const cacheKey = `v9::${normalizeForMatch(effectiveTitle)}::${normalizeForMatch(cleanArtist)}::alt${safeAlt}`;
  const cached = lyricsCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) return cached.data;

  const finalizeLyrics = (resp: LyricsResponse, altCount = 1): LyricsResponse => {
    const detectedLang = detectLyricLanguage(resp.lines);
    const hasExplicitText =
      containsExplicitProfanity(title) || resp.lines.some((l) => !l.isInstrumental && containsExplicitProfanity(l.text));
    const enriched: LyricsResponse = {
      ...resp,
      detectedLang,
      altCount,
      altIndex: safeAlt,
      sourceQuery: customQuery || `${effectiveTitle}${cleanArtist ? ` - ${cleanArtist}` : ''}`,
      ...(hasExplicitText ? { explicit: true } : {}),
    };
    setBoundedCache(lyricsCache, cacheKey, { data: enriched, expiresAt: Date.now() + 6 * 60 * 60 * 1000 });
    return enriched;
  };

  const tryParseRecord = (rec: LrcLibRecord): LyricsResponse | null => {
    if (rec?.syncedLyrics) {
      const parsed = parseLrc(rec.syncedLyrics, duration);
      if (parsed.lines.length > 0) {
        return {
          mode: parsed.hasEnhancedWords ? 'word' : 'line',
          source: 'LRCLIB',
          lines: parsed.lines,
          plainText: rec.plainLyrics || undefined,
        };
      }
    }
    if (rec?.plainLyrics) {
      const plainLines = rec.plainLyrics.split(/\r?\n/).map((t) => t.trim()).filter(Boolean);
      if (plainLines.length > 0) {
        return {
          mode: 'plain',
          source: 'LRCLIB',
          lines: plainLines.map((text, idx) => ({ start: idx * 3, end: (idx + 1) * 3, text, words: [] })),
          plainText: rec.plainLyrics,
        };
      }
    }
    return null;
  };

  const candidates: LyricsResponse[] = [];
  const pushUnique = (resp: LyricsResponse | null) => {
    if (!resp || !resp.lines.length) return;
    const sig = `${resp.source}::${resp.mode}::${resp.lines[0]?.text?.slice(0, 28) || ''}::${resp.lines.length}`;
    if (candidates.some((c) => `${c.source}::${c.mode}::${c.lines[0]?.text?.slice(0, 28) || ''}::${c.lines.length}` === sig)) {
      return;
    }
    candidates.push(resp);
  };

  // When altIndex === 0 and no custom override, return fast primary word-synced winner right away
  // while collecting alternate candidates when altIndex > 0 or customQuery is provided.
  const [amllResult, lpResult] = !customQuery
    ? await Promise.all([
        fetchAmllTtmlLyrics(effectiveTitle, cleanArtist),
        fetchLyricsPlusWordLyrics(effectiveTitle, cleanArtist, duration),
      ])
    : [null, null];

  if (amllResult && amllResult.lines.length > 0) pushUnique(amllResult);
  if (lpResult && lpResult.lines.length > 0) pushUnique(lpResult);

  if (safeAlt === 0 && !customQuery && candidates.some((c) => c.mode === 'word')) {
    return finalizeLyrics(candidates.find((c) => c.mode === 'word')!, Math.max(3, candidates.length));
  }

  const titleVariants = strippedTitle !== effectiveTitle ? [effectiveTitle, strippedTitle] : [effectiveTitle];
  const lrcSyncedList: LyricsResponse[] = [];
  const lrcPlainList: LyricsResponse[] = [];

  const [neteaseRes] = await Promise.all([
    cleanArtist ? fetchNetEaseLyrics(strippedTitle, cleanArtist, duration, Math.floor(safeAlt / 2)) : Promise.resolve(null),
    (async () => {
      try {
        for (const tv of titleVariants) {
          if (safeAlt === 0 && !customQuery && cleanArtist) {
            const getUrl = `https://lrclib.net/api/get?track_name=${encodeURIComponent(tv)}&artist_name=${encodeURIComponent(
              cleanArtist
            )}${duration ? `&duration=${Math.round(duration)}` : ''}`;
            const getRes = await fetch(getUrl, {
              headers: { 'User-Agent': 'HeavenMusicPWA/3.0' },
              signal: AbortSignal.timeout(4200),
            });
            if (getRes.ok) {
              const rec = (await getRes.json()) as LrcLibRecord;
              if (scoreLyricsCandidate(rec, tv, cleanArtist, duration) >= 40) {
                const parsed = tryParseRecord(rec);
                if (parsed?.mode === 'word' || parsed?.mode === 'line') lrcSyncedList.push(parsed);
                else if (parsed?.mode === 'plain') lrcPlainList.push(parsed);
              }
            }
          }

          const searchUrl = cleanArtist
            ? `https://lrclib.net/api/search?track_name=${encodeURIComponent(tv)}&artist_name=${encodeURIComponent(cleanArtist)}`
            : `https://lrclib.net/api/search?q=${encodeURIComponent(tv)}`;
          const searchRes = await fetch(searchUrl, {
            headers: { 'User-Agent': 'HeavenMusicPWA/3.0' },
            signal: AbortSignal.timeout(4200),
          });
          let list: LrcLibRecord[] = searchRes.ok ? await searchRes.json() : [];

          if (!list.length && cleanArtist) {
            const broadRes = await fetch(
              `https://lrclib.net/api/search?q=${encodeURIComponent(`${tv} ${cleanArtist}`.trim())}`,
              { headers: { 'User-Agent': 'HeavenMusicPWA/3.0' }, signal: AbortSignal.timeout(4200) }
            );
            if (broadRes.ok) list = await broadRes.json();
          }

          const scored = list
            .map((rec) => ({
              rec,
              score: customQuery ? (rec.syncedLyrics ? 70 : 40) : scoreLyricsCandidate(rec, tv, cleanArtist, duration),
            }))
            .filter((x) => x.score >= 30)
            .sort((a, b) => b.score - a.score);

          for (const item of scored.slice(0, 6)) {
            const parsed = tryParseRecord(item.rec);
            if (parsed?.mode === 'word' || parsed?.mode === 'line') lrcSyncedList.push(parsed);
            else if (parsed?.mode === 'plain') lrcPlainList.push(parsed);
          }
          if (lrcSyncedList.length >= 4) break;
        }
      } catch {
        // ignore
      }
    })(),
  ]);

  if (neteaseRes?.mode === 'word') pushUnique(neteaseRes);
  lrcSyncedList.forEach((item) => pushUnique(item));
  if (neteaseRes && neteaseRes.lines.length > 0) pushUnique(neteaseRes);
  lrcPlainList.forEach((item) => pushUnique(item));

  if (candidates.length > 0) {
    const picked = candidates[safeAlt % candidates.length];
    return finalizeLyrics(picked, Math.max(candidates.length, 2));
  }

  // Final global plain-lyrics fallback (Lyrics.ovh)
  if (cleanArtist) {
    const ovhRes = await fetchLyricsOvhLyrics(strippedTitle, cleanArtist);
    if (ovhRes) return finalizeLyrics(ovhRes, 1);
  }

  return {
    mode: 'none',
    source: 'none',
    lines: [],
    detectedLang: 'other',
    altCount: 0,
    altIndex: safeAlt,
    sourceQuery: customQuery || `${effectiveTitle}${cleanArtist ? ` - ${cleanArtist}` : ''}`,
    ...(containsExplicitProfanity(title) ? { explicit: true } : {}),
  };
}

// --- Universal Multi-Source Playlist Importer ---
const MAX_IMPORT_TRACKS = 200;

function makeResolveTrack(params: {
  title: string;
  artist?: string;
  album?: string;
  duration?: number;
  artwork?: string;
  explicit?: boolean;
}): TrackItem {
  const title = cleanTrackTitle(decodeHtmlEntities(String(params.title || 'Untitled Track'))).slice(0, 180) || 'Untitled Track';
  const artist = decodeHtmlEntities(String(params.artist || '')).trim().slice(0, 140) || 'Unknown Artist';
  const album = decodeHtmlEntities(String(params.album || '')).trim().slice(0, 140) || 'Imported Playlist';
  const duration = Math.max(0, Math.round(Number(params.duration) || 0));
  const artwork = typeof params.artwork === 'string' && params.artwork.startsWith('http') ? params.artwork : '';
  const explicit = typeof params.explicit === 'boolean' ? params.explicit || containsExplicitProfanity(title) : containsExplicitProfanity(title) ? true : undefined;

  const fallbackQuery = artist !== 'Unknown Artist' ? `${artist} ${title}` : title;
  const id = `resolve:${encodeURIComponent(artist === 'Unknown Artist' ? '' : artist)}|${encodeURIComponent(title)}|${duration}`;
  return {
    id,
    title,
    artist,
    album,
    duration,
    artwork,
    source: 'resolve',
    ...(typeof explicit === 'boolean' ? { explicit } : {}),
    fallbackQuery,
  };
}

function parseDurationValue(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 10000 ? Math.round(raw / 1000) : Math.round(raw);
  }
  const str = String(raw || '').trim();
  if (!str) return 0;
  if (/^\d+$/.test(str)) {
    const n = Number(str);
    return n > 10000 ? Math.round(n / 1000) : n;
  }
  const mmss = str.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (mmss) {
    if (mmss[3] !== undefined) {
      return Number(mmss[1]) * 3600 + Number(mmss[2]) * 60 + Number(mmss[3]);
    }
    return Number(mmss[1]) * 60 + Number(mmss[2]);
  }
  const iso = str.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/i);
  if (iso) {
    return Number(iso[1] || 0) * 3600 + Number(iso[2] || 0) * 60 + Number(iso[3] || 0);
  }
  return 0;
}

function splitArtistTitleDash(raw: string): { artist: string; title: string } {
  const cleaned = decodeHtmlEntities(raw)
    .replace(/^\s*\d{1,3}[.)\]]\s+/, '')
    .replace(/^\s*[-•*]\s+/, '')
    .replace(/\s*\(\d{1,2}:\d{2}\)\s*$/, '')
    .trim();

  const dashMatch = cleaned.match(/^(.+?)\s+[—–-]\s+(.+)$/);
  if (dashMatch) {
    return { artist: dashMatch[1].trim(), title: dashMatch[2].trim() };
  }
  const pipeMatch = cleaned.match(/^(.+?)\s*\|\s*(.+)$/);
  if (pipeMatch) {
    return { title: pipeMatch[1].trim(), artist: pipeMatch[2].trim() };
  }
  const byMatch = cleaned.match(/^(.+?)\s+by\s+(.+)$/i);
  if (byMatch) {
    return { title: byMatch[1].trim(), artist: byMatch[2].trim() };
  }
  return { artist: 'Unknown Artist', title: cleaned };
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i++;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }
  return rows;
}

function parseCsvPlaylist(text: string): { name?: string; tracks: TrackItem[] } {
  const rows = parseCsvRows(text);
  if (rows.length < 2) return { tracks: [] };
  const headers = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9ก-๙\s]/g, ' ').trim());

  const findCol = (patterns: RegExp[]) =>
    headers.findIndex((h) => patterns.some((re) => re.test(h)));

  const titleCol = findCol([/track\s*name/, /^title$/, /^song/, /^name$/, /ชื่อเพลง/]);
  const artistCol = findCol([/artist/, /ศิลปิน/, /creator/, /uploader/]);
  const albumCol = findCol([/album/, /อัลบั้ม/]);
  const durCol = findCol([/duration/, /length/, /time/]);
  const artCol = findCol([/artwork/, /image/, /cover/, /thumbnail/]);

  if (titleCol === -1) return { tracks: [] };

  const tracks: TrackItem[] = [];
  for (let i = 1; i < rows.length && tracks.length < MAX_IMPORT_TRACKS; i++) {
    const cols = rows[i];
    const title = cols[titleCol] || '';
    if (!title) continue;
    const artist = artistCol >= 0 ? cols[artistCol] || '' : '';
    const album = albumCol >= 0 ? cols[albumCol] || '' : '';
    const duration = durCol >= 0 ? parseDurationValue(cols[durCol]) : 0;
    const artwork = artCol >= 0 ? cols[artCol] || '' : '';
    tracks.push(makeResolveTrack({ title, artist, album, duration, artwork }));
  }
  return { tracks };
}

function parseM3uPlaylist(text: string): { name?: string; tracks: TrackItem[] } {
  const lines = text.split(/\r?\n/);
  let playlistName: string | undefined;
  const tracks: TrackItem[] = [];
  let pendingInfo: { artist: string; title: string; duration: number } | null = null;

  for (const rawLine of lines) {
    if (tracks.length >= MAX_IMPORT_TRACKS) break;
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#PLAYLIST:')) {
      playlistName = line.slice('#PLAYLIST:'.length).trim() || playlistName;
      continue;
    }

    if (line.startsWith('#EXTINF:')) {
      const match = line.match(/^#EXTINF:\s*(-?\d+(?:\.\d+)?)\s*,(.*)$/);
      if (match) {
        const duration = Math.max(0, Math.round(Number(match[1]) || 0));
        const label = match[2].trim();
        const { artist, title } = splitArtistTitleDash(label);
        pendingInfo = { artist, title, duration };
      }
      continue;
    }

    if (line.startsWith('#')) continue;

    if (pendingInfo) {
      tracks.push(
        makeResolveTrack({
          title: pendingInfo.title,
          artist: pendingInfo.artist,
          duration: pendingInfo.duration,
        })
      );
      pendingInfo = null;
    } else if (!line.startsWith('http://') && !line.startsWith('https://')) {
      const cleanedFile = line
        .replace(/^.*[\\/]/, '')
        .replace(/\.(mp3|m4a|flac|wav|ogg|aac|opus)$/i, '')
        .replace(/[_]+/g, ' ');
      if (cleanedFile) {
        const { artist, title } = splitArtistTitleDash(cleanedFile);
        tracks.push(makeResolveTrack({ title, artist }));
      }
    }
  }

  if (pendingInfo && tracks.length < MAX_IMPORT_TRACKS) {
    tracks.push(
      makeResolveTrack({
        title: pendingInfo.title,
        artist: pendingInfo.artist,
        duration: pendingInfo.duration,
      })
    );
  }

  return { name: playlistName, tracks };
}

function extractTrackFromJsonObj(obj: Record<string, unknown>): TrackItem | null {
  const inner = (obj.track && typeof obj.track === 'object' ? obj.track : obj) as Record<string, unknown>;
  const rawTitle =
    inner.title || inner.trackName || inner.name || inner.song || inner.track_title || '';
  if (typeof rawTitle !== 'string' || !rawTitle.trim()) return null;

  let artistStr = '';
  if (typeof inner.artist === 'string') artistStr = inner.artist;
  else if (typeof inner.artistName === 'string') artistStr = inner.artistName;
  else if (typeof inner.subtitle === 'string') artistStr = inner.subtitle;
  else if (Array.isArray(inner.artists)) {
    artistStr = inner.artists
      .map((a) => (typeof a === 'string' ? a : (a as { name?: string })?.name || ''))
      .filter(Boolean)
      .join(', ');
  } else if (inner.artist && typeof inner.artist === 'object') {
    artistStr = String((inner.artist as { name?: string }).name || '');
  }

  let albumStr = '';
  if (typeof inner.album === 'string') albumStr = inner.album;
  else if (typeof inner.albumName === 'string') albumStr = inner.albumName;
  else if (inner.album && typeof inner.album === 'object') {
    albumStr = String((inner.album as { name?: string; title?: string }).name || (inner.album as { title?: string }).title || '');
  }

  const duration = parseDurationValue(
    inner.duration ?? inner.durationMs ?? inner.duration_ms ?? inner.durationInMillis ?? inner.lengthSeconds
  );

  let artwork = '';
  if (typeof inner.artwork === 'string') artwork = inner.artwork;
  else if (typeof inner.cover === 'string') artwork = inner.cover;
  else if (typeof inner.thumbnail === 'string') artwork = inner.thumbnail;
  else if (inner.album && typeof inner.album === 'object') {
    const alb = inner.album as { images?: Array<{ url?: string }>; cover_xl?: string };
    artwork = alb.cover_xl || alb.images?.[0]?.url || '';
  }

  const rawExp = inner.explicit ?? inner.isExplicit ?? inner.explicit_lyrics ?? inner.explicitContent;
  const explicit =
    rawExp === true || rawExp === 1 || rawExp === '1' || rawExp === 'true' || inner.trackExplicitness === 'explicit';

  return makeResolveTrack({
    title: rawTitle,
    artist: artistStr,
    album: albumStr,
    duration,
    artwork,
    ...(explicit ? { explicit: true } : {}),
  });
}

function parseJsonPlaylist(text: string): { name?: string; tracks: TrackItem[] } | null {
  try {
    const parsed = JSON.parse(text);
    let list: unknown[] = [];
    let name: string | undefined;

    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      name =
        (typeof obj.name === 'string' && obj.name) ||
        (typeof obj.title === 'string' && obj.title) ||
        (typeof obj.playlistName === 'string' && obj.playlistName) ||
        undefined;

      if (Array.isArray(obj.tracks)) list = obj.tracks;
      else if (obj.tracks && typeof obj.tracks === 'object' && Array.isArray((obj.tracks as { items?: unknown[] }).items)) {
        list = (obj.tracks as { items: unknown[] }).items;
      } else if (Array.isArray(obj.items)) list = obj.items;
      else if (Array.isArray(obj.songs)) list = obj.songs;
      else if (Array.isArray(obj.playlists) && obj.playlists[0] && typeof obj.playlists[0] === 'object') {
        const firstPl = obj.playlists[0] as { name?: string; items?: unknown[]; tracks?: unknown[] };
        name = firstPl.name || name;
        list = firstPl.items || firstPl.tracks || [];
      }
    }

    const tracks: TrackItem[] = [];
    for (const item of list) {
      if (tracks.length >= MAX_IMPORT_TRACKS) break;
      if (item && typeof item === 'object') {
        const track = extractTrackFromJsonObj(item as Record<string, unknown>);
        if (track) tracks.push(track);
      } else if (typeof item === 'string' && item.trim()) {
        const { artist, title } = splitArtistTitleDash(item);
        tracks.push(makeResolveTrack({ title, artist }));
      }
    }
    return tracks.length > 0 ? { name, tracks } : null;
  } catch {
    return null;
  }
}

function parsePlainTextPlaylist(text: string): { name?: string; tracks: TrackItem[] } {
  const lines = text.split(/\r?\n/);
  const tracks: TrackItem[] = [];
  for (const rawLine of lines) {
    if (tracks.length >= MAX_IMPORT_TRACKS) break;
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    if (/^https?:\/\//i.test(line)) continue;
    const { artist, title } = splitArtistTitleDash(line);
    if (title.length >= 2) {
      tracks.push(makeResolveTrack({ title, artist }));
    }
  }
  return { tracks };
}

function parseTextAuto(rawText: string, lang: 'th' | 'en' = 'th'): { name?: string; sourceLabel: string; tracks: TrackItem[] } {
  const trimmed = rawText.trim();
  if (!trimmed) return { sourceLabel: lang === 'en' ? 'Text' : 'ข้อความ', tracks: [] };

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const jsonRes = parseJsonPlaylist(trimmed);
    if (jsonRes && jsonRes.tracks.length > 0) {
      return { ...jsonRes, sourceLabel: lang === 'en' ? 'JSON File' : 'ไฟล์ JSON' };
    }
  }

  if (/^#EXTM3U|#EXTINF:|#PLAYLIST:/m.test(trimmed)) {
    const m3uRes = parseM3uPlaylist(trimmed);
    if (m3uRes.tracks.length > 0) {
      return { ...m3uRes, sourceLabel: lang === 'en' ? 'M3U / M3U8 File' : 'ไฟล์ M3U / M3U8' };
    }
  }

  const firstLine = trimmed.split(/\r?\n/)[0] || '';
  if (firstLine.includes(',') && /(track|song|title|artist|album|ชื่อเพลง|ศิลปิน)/i.test(firstLine)) {
    const csvRes = parseCsvPlaylist(trimmed);
    if (csvRes.tracks.length > 0) {
      return { ...csvRes, sourceLabel: lang === 'en' ? 'CSV File' : 'ไฟล์ CSV' };
    }
  }

  const textRes = parsePlainTextPlaylist(trimmed);
  return { ...textRes, sourceLabel: lang === 'en' ? 'Track List' : 'รายชื่อเพลง' };
}

function parseYouTubePlaylistId(input: string): string | null {
  const trimmed = input.trim();
  if (/^(PL|OLAK5uy_|RDCLAK5uy_|UU|LL|FL)[a-zA-Z0-9_-]{10,}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase();
    if (host.includes('youtube.com') || host.includes('youtu.be') || host.includes('piped.') || host.includes('invidious')) {
      return u.searchParams.get('list');
    }
  } catch {
    // ignore
  }
  return null;
}

async function importFromYouTube(listId: string): Promise<{ name: string; sourceLabel: string; tracks: TrackItem[] } | null> {
  // 1. Piped instances
  for (const base of PIPED_INSTANCES.slice(0, 5)) {
    try {
      const res = await fetch(`${base}/playlists/${encodeURIComponent(listId)}`, {
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const streams = Array.isArray(data?.relatedStreams) ? data.relatedStreams : [];
      if (!streams.length) continue;

      const tracks: TrackItem[] = [];
      for (const s of streams) {
        if (tracks.length >= MAX_IMPORT_TRACKS) break;
        const match = String(s.url || '').match(/v=([a-zA-Z0-9_-]{11})/);
        const videoId = match?.[1];
        if (!videoId) continue;
        const title = cleanTrackTitle(s.title || 'Untitled');
        const artist = String(s.uploaderName || 'Unknown Artist').replace(/\s*-\s*Topic$/i, '').trim();
        tracks.push({
          id: `piped:${videoId}`,
          videoId,
          title,
          artist,
          album: data.name || 'YouTube Playlist',
          duration: Math.max(0, Number(s.duration) || 0),
          artwork: s.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          source: 'piped',
          fallbackQuery: `${artist} ${title}`,
        });
      }
      if (tracks.length > 0) {
        return {
          name: data.name || 'YouTube Playlist',
          sourceLabel: 'YouTube / YouTube Music',
          tracks,
        };
      }
    } catch {
      // next instance
    }
  }

  // 2. Invidious instances
  for (const base of INVIDIOUS_INSTANCES.slice(0, 4)) {
    try {
      const res = await fetch(`${base}/api/v1/playlists/${encodeURIComponent(listId)}`, {
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const videos = Array.isArray(data?.videos) ? data.videos : [];
      if (!videos.length) continue;

      const tracks: TrackItem[] = videos.slice(0, MAX_IMPORT_TRACKS).map(
        (v: {
          videoId: string;
          title?: string;
          author?: string;
          lengthSeconds?: number;
          videoThumbnails?: Array<{ url?: string }>;
        }) => {
          const title = cleanTrackTitle(v.title || 'Untitled');
          const artist = String(v.author || 'Unknown Artist').replace(/\s*-\s*Topic$/i, '').trim();
          const rawThumb = String(v.videoThumbnails?.[0]?.url || '').trim();
          const artwork = rawThumb.startsWith('http')
            ? rawThumb
            : rawThumb.startsWith('/')
            ? `https://i.ytimg.com${rawThumb}`
            : `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;
          return {
            id: `piped:${v.videoId}`,
            videoId: v.videoId,
            title,
            artist,
            album: data.title || 'YouTube Playlist',
            duration: Math.max(0, Number(v.lengthSeconds) || 0),
            artwork,
            source: 'piped',
            fallbackQuery: `${artist} ${title}`,
          };
        }
      );
      if (tracks.length > 0) {
        return {
          name: data.title || 'YouTube Playlist',
          sourceLabel: 'YouTube / YouTube Music',
          tracks,
        };
      }
    } catch {
      // next
    }
  }

  // 3. Direct YouTube SSR ytInitialData HTML fallback
  try {
    const page = await safeFetchPublicUrl(`https://www.youtube.com/playlist?list=${encodeURIComponent(listId)}`);
    if (page && page.status < 400 && page.text) {
      const initMatch = page.text.match(/var\s+ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
      if (initMatch?.[1]) {
        const ytData = JSON.parse(initMatch[1]);
        const title =
          ytData?.metadata?.playlistMetadataRenderer?.title ||
          ytData?.header?.playlistHeaderRenderer?.title?.simpleText ||
          'YouTube Playlist';
        const tabs = ytData?.contents?.twoColumnBrowseResultsRenderer?.tabs || [];
        const sectionContents =
          tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.itemSectionRenderer?.contents?.[0]
            ?.playlistVideoListRenderer?.contents || [];

        const tracks: TrackItem[] = [];
        for (const item of sectionContents) {
          if (tracks.length >= MAX_IMPORT_TRACKS) break;
          const renderer = item?.playlistVideoRenderer;
          if (!renderer?.videoId) continue;
          const rawTitle =
            renderer.title?.runs?.map((r: { text?: string }) => r.text || '').join('') ||
            renderer.title?.simpleText ||
            'Untitled';
          const artist = (
            renderer.shortBylineText?.runs?.[0]?.text ||
            renderer.longBylineText?.runs?.[0]?.text ||
            'Unknown Artist'
          )
            .replace(/\s*-\s*Topic$/i, '')
            .trim();
          const thumbs = renderer.thumbnail?.thumbnails || [];
          const art = thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${renderer.videoId}/hqdefault.jpg`;
          tracks.push({
            id: `piped:${renderer.videoId}`,
            videoId: renderer.videoId,
            title: cleanTrackTitle(rawTitle),
            artist,
            album: title,
            duration: Math.max(0, Number(renderer.lengthSeconds) || 0),
            artwork: art,
            source: 'piped',
            fallbackQuery: `${artist} ${cleanTrackTitle(rawTitle)}`,
          });
        }
        if (tracks.length > 0) {
          return { name: title, sourceLabel: 'YouTube / YouTube Music', tracks };
        }
      }
    }
  } catch {
    // ignore
  }
  return null;
}

async function importFromSpotify(rawUrl: string): Promise<{ name: string; sourceLabel: string; tracks: TrackItem[] } | null> {
  let targetUrl = rawUrl.trim();
  const uriMatch = targetUrl.match(/^spotify:(playlist|album):([a-zA-Z0-9]+)$/);
  if (uriMatch) {
    targetUrl = `https://open.spotify.com/${uriMatch[1]}/${uriMatch[2]}`;
  }

  // Resolve short spotify.link redirects safely if needed
  if (targetUrl.includes('spotify.link') || targetUrl.includes('spoti.fi')) {
    const resolved = await safeFetchPublicUrl(targetUrl);
    if (resolved?.finalUrl) targetUrl = resolved.finalUrl;
  }

  const spMatch = targetUrl.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(playlist|album)\/([a-zA-Z0-9]+)/i);
  if (!spMatch) return null;
  const kind = spMatch[1].toLowerCase();
  const id = spMatch[2];

  // 1. Public Spotify Embed endpoint (__NEXT_DATA__)
  const embedPage = await safeFetchPublicUrl(`https://open.spotify.com/embed/${kind}/${id}`);
  if (embedPage && embedPage.status < 400 && embedPage.text) {
    const nextMatch = embedPage.text.match(/<script\s+id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
    if (nextMatch?.[1]) {
      try {
        const nextJson = JSON.parse(nextMatch[1]);
        const entity = nextJson?.props?.pageProps?.state?.data?.entity;
        const name = entity?.name || entity?.title || `Spotify ${kind === 'album' ? 'Album' : 'Playlist'}`;
        const coverList = entity?.coverArt?.sources || entity?.visualIdentity?.image || [];
        const playlistCover = coverList[0]?.url || '';
        const rawList = entity?.trackList || entity?.tracks?.items || [];

        const tracks: TrackItem[] = [];
        for (const item of rawList) {
          if (tracks.length >= MAX_IMPORT_TRACKS) break;
          const trackObj = item.track || item;
          const title = String(trackObj.title || trackObj.name).replace(/\s+/g, ' ').trim();
          if (!title) continue;
          const rawArtist =
            trackObj.subtitle ||
            (Array.isArray(trackObj.artists)
              ? trackObj.artists.map((a: { name?: string }) => a.name).filter(Boolean).join(', ')
              : '') ||
            'Unknown Artist';
          const artist = String(rawArtist).replace(/\s+/g, ' ').trim() || 'Unknown Artist';
          const dur = parseDurationValue(trackObj.duration ?? trackObj.duration_ms);
          tracks.push(
            makeResolveTrack({
              title,
              artist,
              album: kind === 'album' ? name : 'Spotify Playlist',
              duration: dur,
              artwork: playlistCover,
            })
          );
        }
        if (tracks.length > 0) {
          return { name, sourceLabel: 'Spotify', tracks };
        }
      } catch {
        // fallback below
      }
    }
  }

  // 2. Fallback: open.spotify.com SSR page metadata
  const mainPage = await safeFetchPublicUrl(`https://open.spotify.com/${kind}/${id}`);
  if (mainPage && mainPage.status < 400 && mainPage.text) {
    const titleMatch = mainPage.text.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i);
    const playlistName = decodeHtmlEntities(titleMatch?.[1] || 'Spotify Playlist');
    const htmlParsed = parseHtmlPlaylistMetadata(mainPage.text);
    if (htmlParsed.tracks.length > 0) {
      return {
        name: htmlParsed.name || playlistName,
        sourceLabel: 'Spotify',
        tracks: htmlParsed.tracks,
      };
    }
  }

  return null;
}

async function importFromAppleMusic(rawUrl: string): Promise<{ name: string; sourceLabel: string; tracks: TrackItem[] } | null> {
  const parsed = new URL(rawUrl);
  // Album URL -> official iTunes Lookup API
  const albumMatch = parsed.pathname.match(/\/album\/[^/]+\/(?:id)?(\d+)/i);
  if (albumMatch?.[1]) {
    const albumId = albumMatch[1];
    try {
      const res = await fetch(`https://itunes.apple.com/lookup?id=${albumId}&entity=song&limit=200`, {
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const data = await res.json();
        const results = data?.results || [];
        const col = results.find((r: { wrapperType?: string }) => r.wrapperType === 'collection');
        const songs = results.filter((r: { wrapperType?: string }) => r.wrapperType === 'track');
        if (songs.length > 0) {
          const tracks: TrackItem[] = songs.slice(0, MAX_IMPORT_TRACKS).map(
            (s: { trackName: string; artistName: string; collectionName?: string; trackTimeMillis?: number; artworkUrl100?: string }) =>
              makeResolveTrack({
                title: s.trackName,
                artist: s.artistName,
                album: s.collectionName || col?.collectionName || 'Apple Music',
                duration: Math.round((s.trackTimeMillis || 0) / 1000),
                artwork: (s.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
              })
          );
          return {
            name: col?.collectionName || 'Apple Music Album',
            sourceLabel: 'Apple Music',
            tracks,
          };
        }
      }
    } catch {
      // fallback to HTML parsing below
    }
  }

  // Playlist / general Apple Music page
  const page = await safeFetchPublicUrl(rawUrl);
  if (!page || page.status >= 400 || !page.text) return null;

  const serializedMatch = page.text.match(/<script[^>]+id="serialized-server-data"[^>]*>([\s\S]*?)<\/script>/i);
  if (serializedMatch?.[1]) {
    try {
      const json = JSON.parse(serializedMatch[1]);
      const tracks: TrackItem[] = [];
      let playlistName = '';
      const seen = new Set<string>();

      const walk = (node: unknown) => {
        if (!node || typeof node !== 'object' || tracks.length >= MAX_IMPORT_TRACKS) return;
        if (Array.isArray(node)) {
          for (const item of node) walk(item);
          return;
        }
        const obj = node as Record<string, unknown>;
        if (!playlistName && obj.playlistHeader && typeof obj.playlistHeader === 'object') {
          playlistName = String((obj.playlistHeader as { title?: string }).title || '');
        }
        if (typeof obj.title === 'string' && typeof obj.artistName === 'string' && obj.duration) {
          const key = `${obj.title}::${obj.artistName}`;
          if (!seen.has(key)) {
            seen.add(key);
            const artObj = obj.artwork as { dictionary?: { url?: string }; url?: string } | undefined;
            const rawArt = (artObj?.dictionary?.url || artObj?.url || '')
              .replace('{w}', '600')
              .replace('{h}', '600')
              .replace('{f}', 'jpg');
            tracks.push(
              makeResolveTrack({
                title: obj.title,
                artist: obj.artistName,
                album: typeof obj.albumName === 'string' ? obj.albumName : 'Apple Music',
                duration: parseDurationValue(obj.duration),
                artwork: rawArt,
              })
            );
          }
        }
        if (obj.attributes && typeof obj.attributes === 'object') {
          const attr = obj.attributes as Record<string, unknown>;
          if (typeof attr.name === 'string' && typeof attr.artistName === 'string' && attr.durationInMillis) {
            const key = `${attr.name}::${attr.artistName}`;
            if (!seen.has(key)) {
              seen.add(key);
              const artObj = attr.artwork as { url?: string } | undefined;
              const rawArt = (artObj?.url || '').replace('{w}', '600').replace('{h}', '600');
              tracks.push(
                makeResolveTrack({
                  title: attr.name,
                  artist: attr.artistName,
                  album: typeof attr.albumName === 'string' ? attr.albumName : 'Apple Music',
                  duration: parseDurationValue(attr.durationInMillis),
                  artwork: rawArt,
                })
              );
            }
          }
        }
        for (const val of Object.values(obj)) walk(val);
      };

      walk(json);
      if (tracks.length > 0) {
        const ogTitle = page.text.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i)?.[1];
        return {
          name: playlistName || (ogTitle ? decodeHtmlEntities(ogTitle).replace(/\s+on Apple Music$/i, '') : 'Apple Music Playlist'),
          sourceLabel: 'Apple Music',
          tracks,
        };
      }
    } catch {
      // fallback
    }
  }

  const htmlParsed = parseHtmlPlaylistMetadata(page.text);
  if (htmlParsed.tracks.length > 0) {
    return {
      name: (htmlParsed.name || 'Apple Music Playlist').replace(/\s+on Apple Music$/i, ''),
      sourceLabel: 'Apple Music',
      tracks: htmlParsed.tracks,
    };
  }
  return null;
}

async function importFromDeezer(rawUrl: string): Promise<{ name: string; sourceLabel: string; tracks: TrackItem[] } | null> {
  let targetUrl = rawUrl;
  if (rawUrl.includes('deezer.page.link')) {
    const resolved = await safeFetchPublicUrl(rawUrl);
    if (resolved?.finalUrl) targetUrl = resolved.finalUrl;
  }
  const m = targetUrl.match(/deezer\.com\/(?:[a-z]{2}\/)?(playlist|album)\/(\d+)/i);
  if (!m) return null;
  const kind = m[1].toLowerCase();
  const id = m[2];
  try {
    const res = await fetch(`https://api.deezer.com/${kind}/${id}`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const data = await res.json();
    const list = data?.tracks?.data || [];
    if (!list.length) return null;
    const tracks: TrackItem[] = list.slice(0, MAX_IMPORT_TRACKS).map(
      (t: {
        title: string;
        duration?: number;
        artist?: { name?: string };
        album?: { title?: string; cover_xl?: string; cover_big?: string };
      }) =>
        makeResolveTrack({
          title: t.title,
          artist: t.artist?.name || 'Unknown Artist',
          album: t.album?.title || data.title || 'Deezer',
          duration: Number(t.duration) || 0,
          artwork: t.album?.cover_xl || t.album?.cover_big || data.cover_xl || data.picture_xl || '',
        })
    );
    return {
      name: data.title || `Deezer ${kind}`,
      sourceLabel: 'Deezer',
      tracks,
    };
  } catch {
    return null;
  }
}

async function importFromSoundCloud(rawUrl: string): Promise<{ name: string; sourceLabel: string; tracks: TrackItem[] } | null> {
  let targetUrl = rawUrl;
  if (rawUrl.includes('on.soundcloud.com')) {
    const resolved = await safeFetchPublicUrl(rawUrl);
    if (resolved?.finalUrl) targetUrl = resolved.finalUrl;
  }

  const clientId = await getSoundCloudClientId();
  if (clientId) {
    try {
      const res = await fetch(
        `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(targetUrl)}&client_id=${clientId}`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.tracks) && data.tracks.length > 0) {
          const tracks: TrackItem[] = data.tracks.slice(0, MAX_IMPORT_TRACKS).map(
            (t: {
              id: number;
              title?: string;
              duration?: number;
              artwork_url?: string;
              user?: { username?: string; avatar_url?: string };
            }) => {
              const title = cleanTrackTitle(t.title || 'Untitled');
              const artist = t.user?.username || data.user?.username || 'SoundCloud Artist';
              if (t.id && t.title) {
                return {
                  id: `sc:${t.id}`,
                  title,
                  artist,
                  album: data.title || 'SoundCloud Set',
                  duration: Math.round((t.duration || 0) / 1000),
                  artwork: (t.artwork_url || t.user?.avatar_url || data.artwork_url || '').replace('-large.', '-t500x500.'),
                  source: 'soundcloud' as const,
                  fallbackQuery: `${artist} ${title}`,
                };
              }
              return makeResolveTrack({ title, artist });
            }
          );
          return {
            name: data.title || 'SoundCloud Playlist',
            sourceLabel: 'SoundCloud',
            tracks,
          };
        }
      }
    } catch {
      // fallback to HTML hydration
    }
  }

  const page = await safeFetchPublicUrl(targetUrl);
  if (!page || page.status >= 400) return null;
  const hydMatch = page.text.match(/window\.__sc_hydration\s*=\s*(\[[\s\S]*?\]);\s*<\/script>/);
  if (hydMatch?.[1]) {
    try {
      const hyd = JSON.parse(hydMatch[1]) as Array<{ hydratable?: string; data?: { title?: string; tracks?: Array<{ id?: number; title?: string; duration?: number; artwork_url?: string; user?: { username?: string } }> } }>;
      const pl = hyd.find((h) => h.hydratable === 'playlist' && h.data?.tracks?.length);
      if (pl?.data?.tracks?.length) {
        const tracks: TrackItem[] = pl.data.tracks
          .filter((t) => t.title)
          .slice(0, MAX_IMPORT_TRACKS)
          .map((t) =>
            makeResolveTrack({
              title: t.title || 'Untitled',
              artist: t.user?.username || 'SoundCloud',
              album: pl.data?.title || 'SoundCloud',
              duration: Math.round((t.duration || 0) / 1000),
              artwork: (t.artwork_url || '').replace('-large.', '-t500x500.'),
            })
          );
        if (tracks.length > 0) {
          return {
            name: pl.data.title || 'SoundCloud Playlist',
            sourceLabel: 'SoundCloud',
            tracks,
          };
        }
      }
    } catch {
      // ignore
    }
  }
  return null;
}

async function importFromAudius(rawUrl: string): Promise<{ name: string; sourceLabel: string; tracks: TrackItem[] } | null> {
  for (const host of AUDIUS_HOSTS) {
    try {
      const res = await fetch(`${host}/v1/resolve?url=${encodeURIComponent(rawUrl)}&app_name=HeavenMusic`, {
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) continue;
      const json = await res.json();
      const data = Array.isArray(json?.data) ? json.data[0] : json?.data;
      const list = data?.tracks || [];
      if (!list.length) continue;
      const tracks: TrackItem[] = list.slice(0, MAX_IMPORT_TRACKS).map(
        (t: {
          id: string;
          title: string;
          duration?: number;
          user?: { name?: string };
          artwork?: { '1000x1000'?: string; '480x480'?: string };
        }) => {
          const streamUrl = `${host}/v1/tracks/${t.id}/stream?app_name=HeavenMusic`;
          return {
            id: `audius:${t.id}`,
            title: cleanTrackTitle(t.title || 'Untitled'),
            artist: t.user?.name || 'Audius Artist',
            album: data.playlist_name || 'Audius',
            duration: Number(t.duration) || 0,
            artwork: t.artwork?.['1000x1000'] || t.artwork?.['480x480'] || '',
            source: 'audius' as const,
            streamUrl,
            fallbackQuery: `${t.user?.name || ''} ${cleanTrackTitle(t.title || '')}`,
          };
        }
      );
      return {
        name: data.playlist_name || 'Audius Playlist',
        sourceLabel: 'Audius',
        tracks,
      };
    } catch {
      // next host
    }
  }
  return null;
}

async function importFromJioSaavn(rawUrl: string): Promise<{ name: string; sourceLabel: string; tracks: TrackItem[] } | null> {
  for (const base of SAAVN_INSTANCES) {
    try {
      const isAlbum = /\/album\//i.test(rawUrl);
      const endpoint = base.includes('sumit.co')
        ? `${base}/api/${isAlbum ? 'albums' : 'playlists'}?link=${encodeURIComponent(rawUrl)}`
        : `${base}/${isAlbum ? 'albums' : 'playlists'}?link=${encodeURIComponent(rawUrl)}`;
      const res = await fetch(endpoint, { signal: AbortSignal.timeout(4500) });
      if (!res.ok) continue;
      const json = await res.json();
      const data = json?.data;
      const songs = data?.songs || [];
      if (!songs.length) continue;
      const tracks: TrackItem[] = songs.slice(0, MAX_IMPORT_TRACKS).map(
        (s: {
          id: string;
          name: string;
          duration?: number | string;
          album?: { name?: string };
          artists?: { primary?: Array<{ name?: string }> };
          primaryArtists?: string;
          image?: Array<{ url?: string; link?: string }>;
          downloadUrl?: Array<{ url?: string; link?: string }>;
        }) => {
          const title = cleanTrackTitle(decodeHtmlEntities(s.name || 'Untitled'));
          const artist = decodeHtmlEntities(
            s.artists?.primary?.map((a) => a.name).filter(Boolean).join(', ') || s.primaryArtists || 'Unknown Artist'
          );
          const dl = s.downloadUrl || [];
          const streamUrl = dl[dl.length - 1]?.url || dl[dl.length - 1]?.link;
          const imgs = s.image || [];
          const artwork = imgs[imgs.length - 1]?.url || imgs[imgs.length - 1]?.link || '';
          return {
            id: `saavn:${s.id}`,
            title,
            artist,
            album: decodeHtmlEntities(s.album?.name || data.name || 'JioSaavn'),
            duration: Number(s.duration) || 0,
            artwork,
            source: 'saavn' as const,
            streamUrl,
            fallbackQuery: `${artist} ${title}`,
          };
        }
      );
      return {
        name: decodeHtmlEntities(data.name || data.title || 'JioSaavn Playlist'),
        sourceLabel: 'JioSaavn',
        tracks,
      };
    } catch {
      // next
    }
  }
  return null;
}

function parseHtmlPlaylistMetadata(html: string): { name?: string; tracks: TrackItem[] } {
  const tracks: TrackItem[] = [];
  let playlistName: string | undefined;

  const ogTitle = html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i)?.[1]
    || html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1];
  if (ogTitle) playlistName = decodeHtmlEntities(ogTitle.trim());

  // 1. JSON-LD Schema.org MusicPlaylist / MusicAlbum / ItemList
  const ldMatches = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const m of ldMatches) {
    try {
      const ld = JSON.parse(m[1]);
      const items = Array.isArray(ld) ? ld : [ld];
      for (const node of items) {
        if (!node || typeof node !== 'object') continue;
        if (typeof node.name === 'string' && !playlistName) playlistName = node.name;
        const list = node.track || node.itemListElement || [];
        if (Array.isArray(list)) {
          for (const entry of list) {
            if (tracks.length >= MAX_IMPORT_TRACKS) break;
            const item = entry?.item || entry;
            if (!item || typeof item !== 'object') continue;
            const title = item.name || item.title;
            if (typeof title !== 'string' || !title.trim()) continue;
            const artist =
              typeof item.byArtist === 'string'
                ? item.byArtist
                : item.byArtist?.name || item.author?.name || '';
            const duration = parseDurationValue(item.duration);
            const artwork = typeof item.image === 'string' ? item.image : item.image?.url || '';
            tracks.push(makeResolveTrack({ title, artist, album: playlistName, duration, artwork }));
          }
        }
      }
    } catch {
      // ignore invalid JSON-LD
    }
  }

  // 2. OpenGraph music:song tags fallback (description often holds "Artist · Song" on many services)
  if (!tracks.length) {
    const songMetas = [...html.matchAll(/<meta\s+(?:property|name)=["']music:song["']\s+content=["']([^"']+)["']/gi)];
    for (const sm of songMetas) {
      if (tracks.length >= MAX_IMPORT_TRACKS) break;
      const val = sm[1].trim();
      if (val && !val.startsWith('http')) {
        const { artist, title } = splitArtistTitleDash(val);
        tracks.push(makeResolveTrack({ title, artist, album: playlistName }));
      }
    }
  }

  return { name: playlistName, tracks };
}

async function enrichImportedTracksMissingArtwork(tracks: TrackItem[]): Promise<TrackItem[]> {
  const result = [...tracks];
  const indicesToEnrich = result
    .map((t, idx) => ({ t, idx }))
    .filter(({ t }) => !t.artwork)
    .slice(0, 30);

  if (!indicesToEnrich.length) return result;

  let cursor = 0;
  const worker = async () => {
    while (cursor < indicesToEnrich.length) {
      const { t, idx } = indicesToEnrich[cursor++];
      try {
        const q = t.artist && t.artist !== 'Unknown Artist' ? `${t.artist} ${t.title}` : t.title;
        const res = await fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=3`,
          { signal: AbortSignal.timeout(2200) }
        );
        if (!res.ok) continue;
        const data = await res.json();
        const hit = data?.results?.[0];
        if (hit) {
          result[idx] = {
            ...t,
            artwork: (hit.artworkUrl100 || '').replace('100x100bb', '600x600bb') || t.artwork,
            artist: t.artist === 'Unknown Artist' && hit.artistName ? hit.artistName : t.artist,
            album: t.album === 'Imported Playlist' && hit.collectionName ? hit.collectionName : t.album,
            duration: t.duration || Math.round((hit.trackTimeMillis || 0) / 1000),
          };
        }
      } catch {
        // ignore single-track enrichment failure
      }
    }
  };

  const workers = Array.from({ length: Math.min(6, indicesToEnrich.length) }, () => worker());
  await Promise.all(workers);
  return result;
}

// --- Express App Setup ---
async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // Origin-allowlist CORS for packaged builds (Electron localhost, Capacitor Android, GitHub Pages)
  const extraAllowedOrigins = new Set(
    (process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  );
  app.use('/api', (req: Request, res: Response, next) => {
    const origin = req.headers.origin;
    if (origin && typeof origin === 'string') {
      let allowed = false;
      try {
        const parsed = new URL(origin);
        const currentOrigin = resolveRequestOrigin(req);
        if (
          origin === currentOrigin ||
          extraAllowedOrigins.has(origin) ||
          origin === 'https://phoophoominpanya-dot.github.io' ||
          origin === 'capacitor://localhost' ||
          parsed.hostname === 'localhost' ||
          parsed.hostname === '127.0.0.1'
        ) {
          allowed = true;
        }
      } catch {
        allowed = false;
      }
      if (allowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,Range,X-Requested-With');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Range,Accept-Ranges,Content-Length,Content-Type');
      }
      if (req.method === 'OPTIONS') {
        return res.status(allowed ? 204 : 403).end();
      }
    }
    next();
  });

  const oauthGlobal = globalThis as typeof globalThis & {
    __heavenPendingOAuthStates?: Map<string, { nonceHash: string; expiresAt: number; appCallback?: boolean }>;
    __heavenUserSessions?: Map<string, { accessToken: string; user: any; expiresAt: number }>;
  };
  const pendingOAuthStates = (oauthGlobal.__heavenPendingOAuthStates ??= new Map());
  const userSessions = (oauthGlobal.__heavenUserSessions ??= new Map());

  const MAX_OAUTH_STATES = 1000;
  const MAX_OAUTH_SESSIONS = 5000;
  const STATE_COOKIE_OPTIONS = {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path: '/auth/callback',
  };
  const SESSION_COOKIE_OPTIONS = {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path: '/',
  };

  function pruneBoundedMap<V extends { expiresAt: number }>(map: Map<string, V>, maxEntries: number): void {
    const now = Date.now();
    for (const [key, entry] of map.entries()) {
      if (entry.expiresAt <= now) map.delete(key);
    }
    while (map.size >= maxEntries) {
      const oldestKey = map.keys().next().value;
      if (!oldestKey) break;
      map.delete(oldestKey);
    }
  }

  function sha256Hex(val: string): string {
    return crypto.createHash('sha256').update(val, 'utf8').digest('hex');
  }

  function isDiscordOAuthConfigured(): boolean {
    return Boolean(process.env.DISCORD_CLIENT_ID?.trim() && process.env.DISCORD_CLIENT_SECRET?.trim());
  }

  app.get('/api/auth/url', (req: Request, res: Response) => {
    const clientId = process.env.DISCORD_CLIENT_ID?.trim();
    const clientSecret = process.env.DISCORD_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      return res.status(500).json({
        missingConfig: true,
        error: 'DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET are not configured in Settings > Secrets.',
      });
    }
    const isAppClient = req.query.client === 'app';
    const origin = resolveRequestOrigin(req);
    const redirectUri = `${origin}/auth/callback`;
    const state = crypto.randomBytes(32).toString('hex');
    const nonce = crypto.randomBytes(32).toString('hex');

    pruneBoundedMap(pendingOAuthStates, MAX_OAUTH_STATES);
    pendingOAuthStates.set(state, {
      nonceHash: sha256Hex(nonce),
      expiresAt: Date.now() + 10 * 60 * 1000,
      appCallback: isAppClient,
    });

    res.cookie('oauth_state_nonce', nonce, {
      ...STATE_COOKIE_OPTIONS,
      maxAge: 600000,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'identify',
      state,
    });

    res.json({ url: `https://discord.com/api/oauth2/authorize?${params.toString()}` });
  });

  app.get(['/auth/callback', '/auth/callback/'], async (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const error = typeof req.query.error === 'string' ? req.query.error : '';
    const cookieNonce = req.cookies?.oauth_state_nonce;

    res.clearCookie('oauth_state_nonce', STATE_COOKIE_OPTIONS);

    const escapeHtml = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const renderHtml = (
      success: boolean,
      errMsg?: string,
      opts?: { appCallback?: boolean; userId?: string; username?: string }
    ) => {
      const payload = success ? { type: 'OAUTH_AUTH_SUCCESS' } : { type: 'OAUTH_AUTH_ERROR', error: errMsg || 'Authentication failed' };
      const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
      const safeMsg = escapeHtml(errMsg || 'Authentication failed');

      if (opts?.appCallback) {
        const deepParams = new URLSearchParams();
        if (success) {
          deepParams.set('status', 'ok');
          if (opts.userId) deepParams.set('id', String(opts.userId).slice(0, 40));
          if (opts.username) deepParams.set('user', String(opts.username).slice(0, 60));
        } else {
          deepParams.set('error', (errMsg || 'Authentication failed').slice(0, 120));
        }
        const deepLink = `heavenmusic://discord-callback?${deepParams.toString()}`;
        const safeDeepJson = JSON.stringify(deepLink).replace(/</g, '\\u003c');
        const safeDeepAttr = escapeHtml(deepLink);
        return `<!doctype html><html><body style="font-family:system-ui,sans-serif;background:#0a0a0f;color:#fff;display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center;padding:24px;"><div><h2 style="margin:0 0 8px;">${success ? 'Connected to Heaven Music' : 'Connection Failed'}</h2><p style="opacity:.7;margin:0 0 20px;">${success ? 'Returning to the Heaven Music app...' : safeMsg}</p><a href="${safeDeepAttr}" style="display:inline-block;padding:10px 20px;border-radius:999px;background:#5865F2;color:#fff;text-decoration:none;font-weight:600;">Open Heaven Music</a><script>(function(){try{window.location.href=${safeDeepJson};}catch(e){}if(window.opener){window.opener.postMessage(${safeJson}, window.location.origin);}})();</script></div></body></html>`;
      }

      return `<!doctype html><html><body><script>(function(){if(window.opener){window.opener.postMessage(${safeJson}, window.location.origin);window.close();}else{window.location.href='/';}})();</script><p>${success ? 'Connected successfully. Closing...' : safeMsg}</p></body></html>`;
    };

    const stateEntry = state ? pendingOAuthStates.get(state) : undefined;
    const isAppCallback = Boolean(stateEntry?.appCallback);

    if (error || !code || !state) {
      if (state) pendingOAuthStates.delete(state);
      return res.status(400).type('html').send(renderHtml(false, error || 'Invalid OAuth state', { appCallback: isAppCallback }));
    }

    if (!isAppCallback && !cookieNonce) {
      return res.status(400).type('html').send(renderHtml(false, 'Invalid OAuth state'));
    }

    pendingOAuthStates.delete(state);
    if (!stateEntry || stateEntry.expiresAt <= Date.now()) {
      return res.status(400).type('html').send(renderHtml(false, 'Expired or invalid OAuth state', { appCallback: isAppCallback }));
    }

    if (!isAppCallback) {
      const expectedBuf = Buffer.from(stateEntry.nonceHash, 'utf8');
      const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
      if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
        return res.status(400).type('html').send(renderHtml(false, 'CSRF state verification failed'));
      }
    }

    const clientId = process.env.DISCORD_CLIENT_ID?.trim();
    const clientSecret = process.env.DISCORD_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      return res.status(500).type('html').send(renderHtml(false, 'Discord OAuth credentials are not configured', { appCallback: isAppCallback }));
    }
    const origin = resolveRequestOrigin(req);
    const redirectUri = `${origin}/auth/callback`;

    try {
      const tokenResp = await fetch('https://discord.com/api/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
        }),
      });
      const tokenData = await tokenResp.json();
      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error_description || tokenData.error || 'Discord token exchange failed');
      }

      const userResp = await fetch('https://discord.com/api/users/@me', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const userData = await userResp.json();
      if (!userResp.ok || !userData.id) {
        throw new Error('Failed to fetch Discord user profile');
      }

      const sessionId = crypto.randomBytes(32).toString('hex');
      pruneBoundedMap(userSessions, MAX_OAUTH_SESSIONS);
      userSessions.set(sessionId, {
        accessToken: tokenData.access_token,
        user: userData,
        expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
      });

      res.cookie('oauth_session', sessionId, {
        ...SESSION_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      res.type('html').send(
        renderHtml(true, undefined, {
          appCallback: isAppCallback,
          userId: String(userData.id),
          username: String(userData.global_name || userData.username || 'Discord User'),
        })
      );
    } catch (err: any) {
      res.status(500).type('html').send(renderHtml(false, err.message || 'Authentication error', { appCallback: isAppCallback }));
    }
  });

  app.get('/api/auth/status', (req: Request, res: Response) => {
    const configured = isDiscordOAuthConfigured();
    const sessionId = req.cookies?.oauth_session;
    if (!sessionId) return res.json({ connected: false, configured });
    const session = userSessions.get(sessionId);
    if (!session || session.expiresAt <= Date.now()) {
      if (sessionId) userSessions.delete(sessionId);
      return res.json({ connected: false, configured });
    }
    res.json({ connected: true, configured, user: session.user });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req)) {
      return res.status(403).json({ error: 'Forbidden origin' });
    }
    const sessionId = req.cookies?.oauth_session;
    if (sessionId) userSessions.delete(sessionId);
    res.clearCookie('oauth_session', SESSION_COOKIE_OPTIONS);
    res.json({ ok: true });
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      timestamp: Date.now(),
      services: {
        server: 'ok',
        lyricsProviders: 5,
        streamResolvers: 5,
        pipedInstances: PIPED_INSTANCES.length,
        invidiousInstances: INVIDIOUS_INSTANCES.length,
      },
    });
  });

  // Universal Playlist Importer (YouTube/YT Music, Spotify, Apple Music, SoundCloud, Audius, Deezer, JioSaavn, M3U/CSV/JSON/Text/Web)
  app.post('/api/import-playlist', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const rawText = typeof req.body?.text === 'string' ? req.body.text : '';
    const customName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const lang = req.body?.lang === 'en' ? 'en' : 'th';

    if (!rawUrl && !rawText.trim()) {
      return res.status(400).json({
        error:
          lang === 'en'
            ? 'Please paste a playlist link or track list to import'
            : 'กรุณาวางลิงก์เพลย์ลิสต์หรือรายชื่อเพลงที่ต้องการนำเข้า',
      });
    }

    try {
      let imported: { name?: string; sourceLabel: string; tracks: TrackItem[] } | null = null;

      if (rawUrl) {
        const isSpotifyUri = /^spotify:(playlist|album):[a-zA-Z0-9]+$/i.test(rawUrl);
        const normalizedUrl = isSpotifyUri
          ? rawUrl
          : /^https?:\/\//i.test(rawUrl)
          ? rawUrl
          : /^(PL|OLAK5uy_|RDCLAK5uy_|UU|LL|FL)[a-zA-Z0-9_-]{10,}$/.test(rawUrl)
          ? rawUrl
          : `https://${rawUrl}`;

        const ytId = parseYouTubePlaylistId(normalizedUrl);
        if (ytId) {
          imported = await importFromYouTube(ytId);
        } else if (isSpotifyUri || /(open\.spotify\.com|spotify\.link|spoti\.fi)/i.test(normalizedUrl)) {
          imported = await importFromSpotify(normalizedUrl);
        } else {
          const validPublic = await validatePublicHttpUrl(normalizedUrl);
          if (!validPublic) {
            return res.status(400).json({
              error:
                lang === 'en'
                  ? 'Invalid or unreachable link. Please provide a public URL (https://...)'
                  : 'ลิงก์ไม่ถูกต้องหรือไม่สามารถเข้าถึงได้ กรุณาใช้ลิงก์สาธารณะ (https://...)',
            });
          }
          const safeTarget = validPublic.toString();

          if (/music\.apple\.com/i.test(safeTarget)) {
            imported = await importFromAppleMusic(safeTarget);
          } else if (/(deezer\.com|deezer\.page\.link)/i.test(safeTarget)) {
            imported = await importFromDeezer(safeTarget);
          } else if (/(soundcloud\.com|on\.soundcloud\.com)/i.test(safeTarget)) {
            imported = await importFromSoundCloud(safeTarget);
          } else if (/audius\.co/i.test(safeTarget)) {
            imported = await importFromAudius(safeTarget);
          } else if (/jiosaavn\.com/i.test(safeTarget)) {
            imported = await importFromJioSaavn(safeTarget);
          } else {
            // Generic public M3U / JSON / CSV / TXT / Web JSON-LD playlist URL
            const fetched = await safeFetchPublicUrl(safeTarget);
            if (!fetched || fetched.status >= 400) {
              return res.status(400).json({
                error:
                  lang === 'en'
                    ? 'Unable to access this link or public access is restricted'
                    : 'ไม่สามารถเข้าถึงลิงก์นี้ได้ หรือลิงก์ไม่อนุญาตให้ดึงข้อมูลสาธารณะ',
              });
            }
            if (fetched.contentType.includes('html') || /<!doctype html|<html/i.test(fetched.text.slice(0, 400))) {
              const htmlRes = parseHtmlPlaylistMetadata(fetched.text);
              if (htmlRes.tracks.length > 0) {
                imported = { ...htmlRes, sourceLabel: 'Web Playlist' };
              }
            } else {
              const textRes = parseTextAuto(fetched.text, lang);
              if (textRes.tracks.length > 0) {
                imported = textRes;
              }
            }
          }
        }
      } else {
        imported = parseTextAuto(rawText, lang);
      }

      if (!imported || !imported.tracks.length) {
        return res.status(422).json({
          error:
            lang === 'en'
              ? 'No tracks found from this source. Make sure the playlist is public, or paste track names / CSV / M3U in the Text tab.'
              : 'ไม่พบรายชื่อเพลงในแหล่งข้อมูลนี้ ลองตรวจสอบว่าเพลย์ลิสต์เป็นสาธารณะ (Public) หรือคัดลอกรายชื่อเพลง/CSV/M3U มาวางในแท็บข้อความ',
        });
      }

      // Deduplicate and enrich missing artwork cleanly
      const seen = new Set<string>();
      const deduped: TrackItem[] = [];
      for (const t of imported.tracks) {
        const key = `${normalizeForMatch(t.title)}::${normalizeForMatch(t.artist)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        deduped.push(t);
      }

      const enrichedTracks = await enrichImportedTracksMissingArtwork(deduped);
      const finalName =
        customName ||
        imported.name ||
        (lang === 'en' ? `Playlist from ${imported.sourceLabel}` : `เพลย์ลิสต์จาก ${imported.sourceLabel}`);

      return res.json({
        name: finalName,
        sourceLabel: imported.sourceLabel,
        totalParsed: enrichedTracks.length,
        tracks: enrichedTracks,
      });
    } catch {
      return res.status(500).json({
        error:
          lang === 'en'
            ? 'An error occurred while analyzing the playlist. Please try again.'
            : 'เกิดข้อผิดพลาดระหว่างวิเคราะห์เพลย์ลิสต์ กรุณาลองใหม่อีกครั้ง',
      });
    }
  });

  // Home / Listen Now Data
  app.get('/api/home', async (req: Request, res: Response) => {
    const lang = req.query.lang === 'en' ? 'en' : 'th';
    const homeCacheKey = `__home_v4_${lang}__`;
    const cached = jsonCache.get(homeCacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      return res.json(cached.data);
    }

    const moodDefs =
      lang === 'en'
        ? [
            { id: 'tpop', title: 'Thai Pop Charts', subtitle: 'Popular Thai hits and mellow sounds from Thai artists', accentFrom: '#be123c', accentTo: '#2b0614', query: 'Three Man Down' },
            { id: 'energy', title: 'Pop Replay', subtitle: 'Global chart-toppers and upbeat everyday essentials', accentFrom: '#9d174d', accentTo: '#240736', query: 'Sabrina Carpenter Espresso' },
            { id: 'kpop', title: 'K-Pop Spotlight', subtitle: 'Bright Korean pop anthems and sleek productions', accentFrom: '#6d28d9', accentTo: '#140c29', query: 'NewJeans Super Shy' },
            { id: 'latenight', title: 'Late Night Chill', subtitle: 'Dreamy synth-pop and laid-back evening tracks', accentFrom: '#0f766e', accentTo: '#0c1820', query: 'Laufey From The Start' },
            { id: 'rnb', title: 'R&B / Soul Nights', subtitle: 'Deep grooves and silky vocals for after hours', accentFrom: '#b45309', accentTo: '#1c1008', query: 'SZA Snooze' },
            { id: 'phonk', title: 'Phonk & Night Drive', subtitle: 'Heavy basslines for midnight drives and electronic energy', accentFrom: '#334155', accentTo: '#090b10', query: 'INTERWORLD METAMORPHOSIS' },
          ]
        : [
            { id: 'tpop', title: 'Thai Pop ฮิตติดชาร์ต', subtitle: 'เพลงไทยยอดนิยมและซาวด์ละมุนจากศิลปินไทย', accentFrom: '#be123c', accentTo: '#2b0614', query: 'Three Man Down' },
            { id: 'energy', title: 'Pop Replay', subtitle: 'ฮิตติดชาร์ตสากลและจังหวะฟังสบายตลอดวัน', accentFrom: '#9d174d', accentTo: '#240736', query: 'Sabrina Carpenter Espresso' },
            { id: 'kpop', title: 'K-Pop Spotlight', subtitle: 'เพลงป๊อปเกาหลีจังหวะสดใสและโปรดักชันจัดเต็ม', accentFrom: '#6d28d9', accentTo: '#140c29', query: 'NewJeans Super Shy' },
            { id: 'latenight', title: 'Late Night Chill', subtitle: 'ซินธ์ป๊อปและเพลงฟังสบายยามค่ำคืน', accentFrom: '#0f766e', accentTo: '#0c1820', query: 'Laufey From The Start' },
            { id: 'rnb', title: 'R&B / Soul Nights', subtitle: 'กรูฟนุ่มลึกและเสียงร้องละเมียดยามค่ำคืน', accentFrom: '#b45309', accentTo: '#1c1008', query: 'SZA Snooze' },
            { id: 'phonk', title: 'Phonk & Night Drive', subtitle: 'บีทเบสหนักสไตล์ไนต์ไดรฟ์และอิเล็กทรอนิกส์', accentFrom: '#334155', accentTo: '#090b10', query: 'INTERWORLD METAMORPHOSIS' },
          ];

    const artistSeeds = [
      'Taylor Swift',
      'The Weeknd',
      'Three Man Down',
      'Bowkylion',
      'Billie Eilish',
      'Sabrina Carpenter',
      'NewJeans',
      'SZA',
      'Laufey',
      'Bruno Mars',
      'Coldplay',
      'Nont Tanont',
      'Tilly Birds',
      'Jeff Satur',
      'Ariana Grande',
      'Olivia Rodrigo',
    ];

    const calmSeeds = [
      'Joji Glimpse of Us',
      'Laufey From The Start',
      'Billie Eilish Birds of a Feather',
      'SZA Snooze',
      'Frank Ocean Pink + White',
    ];

    const [moodResults, artistMetas, calmResolved] = await Promise.all([
      Promise.all(
        moodDefs.map(async (m) => {
          const tracks = await performUnifiedTrackSearch(m.query);
          return { ...m, tracks: tracks.slice(0, 6) };
        })
      ),
      Promise.all(
        artistSeeds.map(async (name): Promise<ArtistSummary> => {
          const [portrait, meta] = await Promise.all([
            fetchAuthenticArtistPortrait(name),
            searchItunesSongsMeta(name),
          ]);
          const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          return {
            id: `artist-${slug}`,
            name,
            genre: meta[0]?.genre || 'Music',
            artwork: portrait || meta[0]?.artwork || '',
          };
        })
      ),
      Promise.all(
        calmSeeds.map(async (q) => {
          const found = await performUnifiedTrackSearch(q);
          return found[0] || null;
        })
      ),
    ]);

    const seenTrackIds = new Set<string>();
    const featuredTracks = moodResults
      .flatMap((m) => m.tracks.slice(0, 3))
      .filter((t) => {
        if (!t.id || seenTrackIds.has(t.id)) return false;
        seenTrackIds.add(t.id);
        return true;
      });
    const calmTracks = calmResolved.filter((t): t is TrackItem => Boolean(t));
    const payload = { playlists: moodResults, artists: artistMetas, featuredTracks, calmTracks };

    if (featuredTracks.length > 0 || artistMetas.some((a) => Boolean(a.artwork))) {
      setBoundedCache(jsonCache, homeCacheKey, { data: payload, expiresAt: Date.now() + 20 * 60 * 1000 });
    }
    res.json(payload);
  });

  // Filtered Search Endpoint (all | artists | albums | tracks)
  app.get('/api/search', async (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim();
    const type = String(req.query.type || 'all').trim();
    if (!q) return res.json({ artists: [], albums: [], tracks: [], items: [] });

    const [artists, albums, tracks] = await Promise.all([
      type === 'all' || type === 'artists' ? searchArtistsDirectory(q, 8) : Promise.resolve([]),
      type === 'all' || type === 'albums' ? searchAlbumsDirectory(q, undefined, 24) : Promise.resolve([]),
      type === 'all' || type === 'tracks' ? performUnifiedTrackSearch(q) : Promise.resolve([]),
    ]);

    res.json({ artists, albums, tracks, items: tracks });
  });

  async function fetchAppleArtistEditorialBanner(
    artistId?: number,
    artistLinkUrl?: string
  ): Promise<string> {
    const candidatePageUrl =
      artistId && artistId > 0
        ? `https://music.apple.com/us/artist/${artistId}`
        : artistLinkUrl && artistLinkUrl.startsWith('https://music.apple.com/')
        ? artistLinkUrl
        : '';
    if (!candidatePageUrl) return '';

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const htmlRes = await fetch(candidatePageUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
          },
          signal: AbortSignal.timeout(6500),
        });
        if (!htmlRes.ok) {
          if (htmlRes.status >= 500 && attempt === 0) continue;
          return '';
        }
        const html = await htmlRes.text();

        const ogMatch =
          html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
          html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
        const amcBaseMatch = html.match(
          /https:\/\/is\d+-ssl\.mzstatic\.com\/image\/thumb\/AMCArtistImages[^"'\s<>\\]+\/[^/"'\s<>\\]+\.(?:png|jpe?g)/i
        );
        const rawUrl =
          (ogMatch?.[1] && /AMCArtistImages/i.test(ogMatch[1]) ? ogMatch[1] : '') ||
          amcBaseMatch?.[0] ||
          '';
        if (!rawUrl) return '';

        // Strip any Apple suffix (/1200x630cw.png or /{w}x{h}{c}.{f}) to obtain the pure AMCArtistImages base
        const baseUrl = rawUrl.replace(/\/(?:\d+x\d+|\{w\}x\{h\})[^/]*$/i, '').replace(/\/+$/, '');
        // Apple Music 'va' is the face-aware full-bleed editorial wide crop (no white circular OpenGraph frame)
        for (const variant of ['2000x1125va.jpg', '2000x1050va.jpg', '1920x1080va.jpg', '1920x1080cc.jpg', '1200x630cw.png']) {
          const candidate = `${baseUrl}/${variant}`;
          const probe = await fetch(candidate, {
            method: 'HEAD',
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(2500),
          }).catch(() => null);
          if (probe?.ok) return candidate;
        }
        return rawUrl;
      } catch {
        if (attempt === 0) continue;
      }
    }
    return '';
  }

  // Artist Profile (Authentic Artist Portrait + Widescreen Editorial Banner + Complete Apple Music Discography)
  app.get('/api/artist', async (req: Request, res: Response) => {
    const name = String(req.query.name || '').trim();
    const lang = req.query.lang === 'en' ? 'en' : 'th';
    if (!name) return res.status(400).json({ error: 'Missing artist name' });

    const cacheKey = `artist_v12::${lang}::${name.toLowerCase()}`;
    const cached = jsonCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      return res.json(cached.data);
    }

    const fetchJsonWithRetry = async (url: string, timeoutMs = 5500) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
          if (r.ok) return await r.json();
          if (r.status < 500 && r.status !== 429) return null;
        } catch {
          // retry once
        }
        if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 200));
      }
      return null;
    };

    const [deezerArtists, itunesArtistResUS, itunesArtistResTH, streamTracks, wikiBio] = await Promise.all([
      fetch(`https://api.deezer.com/search/artist?q=${encodeURIComponent(name)}&limit=5`, {
        signal: AbortSignal.timeout(4500),
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetchJsonWithRetry(
        `https://itunes.apple.com/search?term=${encodeURIComponent(name)}&entity=musicArtist&limit=6`,
        5500
      ),
      fetchJsonWithRetry(
        `https://itunes.apple.com/search?term=${encodeURIComponent(name)}&entity=musicArtist&country=th&limit=6`,
        5500
      ),
      performUnifiedTrackSearch(name),
      fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(name)}`, {
        signal: AbortSignal.timeout(3500),
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);

    const nameLower = name.toLowerCase();
    const sortedDzArtists = [...(deezerArtists?.data || [])].sort(
      (a: { name?: string; nb_fan?: number }, b: { name?: string; nb_fan?: number }) => {
        const aExact = a.name?.toLowerCase() === nameLower ? 1 : 0;
        const bExact = b.name?.toLowerCase() === nameLower ? 1 : 0;
        if (bExact !== aExact) return bExact - aExact;
        return (b.nb_fan || 0) - (a.nb_fan || 0);
      }
    );
    const matchedDzArtist = sortedDzArtists[0];

    const pickItunesArtist = (
      list: Array<{ artistId?: number; artistName?: string; primaryGenreName?: string; artistLinkUrl?: string }>
    ) =>
      list.find((a) => a.artistName?.toLowerCase() === nameLower) ||
      list.find((a) => a.artistName && artistsShareIdentity(a.artistName, name)) ||
      list[0];

    const matchedItunesArtistUS = pickItunesArtist(itunesArtistResUS?.results || []);
    const matchedItunesArtistTH = pickItunesArtist(itunesArtistResTH?.results || []);
    const matchedItunesArtist = matchedItunesArtistUS || matchedItunesArtistTH;

    const candidateArtistIds = [
      matchedItunesArtistUS?.artistId,
      matchedItunesArtistTH?.artistId,
    ].filter((id): id is number => typeof id === 'number' && id > 0);

    // Fallback: if musicArtist search was throttled/empty, recover artistId via iTunes song search
    if (candidateArtistIds.length === 0) {
      const songArtistFallback = await fetchJsonWithRetry(
        `https://itunes.apple.com/search?term=${encodeURIComponent(name)}&entity=song&limit=6`,
        4500
      );
      const hit = (songArtistFallback?.results || []).find(
        (item: { artistId?: number; artistName?: string }) =>
          typeof item.artistId === 'number' &&
          item.artistId > 0 &&
          item.artistName &&
          artistsShareIdentity(item.artistName, name)
      );
      if (hit?.artistId) candidateArtistIds.push(hit.artistId);
    }

    // Fetch complete Apple Music discography + official catalog tracks + widescreen editorial banner + Deezer popularity + Music Videos
    const primaryItunesId = candidateArtistIds[0];
    const [albums, deezerTopJson, itunesLookupUS, itunesLookupTH, itunesMvRes, appleEditorialBanner] = await Promise.all([
      fetchFullArtistDiscography(name, candidateArtistIds),
      matchedDzArtist?.id
        ? fetch(`https://api.deezer.com/artist/${matchedDzArtist.id}/top?limit=15`, {
            signal: AbortSignal.timeout(3500),
          })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        : Promise.resolve(null),
      primaryItunesId
        ? fetch(`https://itunes.apple.com/lookup?id=${primaryItunesId}&entity=song&limit=60`, {
            signal: AbortSignal.timeout(4000),
          })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        : Promise.resolve(null),
      primaryItunesId
        ? fetch(`https://itunes.apple.com/lookup?id=${primaryItunesId}&entity=song&country=th&limit=60`, {
            signal: AbortSignal.timeout(4000),
          })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        : Promise.resolve(null),
      fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(name)}&entity=musicVideo&limit=14`, {
        signal: AbortSignal.timeout(3500),
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetchAppleArtistEditorialBanner(primaryItunesId, matchedItunesArtist?.artistLinkUrl),
    ]);

    const rawItunesSongs = [...(itunesLookupUS?.results || []), ...(itunesLookupTH?.results || [])];
    const itunesCatalogTracks: ItunesSongMeta[] = rawItunesSongs
      .filter(
        (item: { wrapperType?: string; kind?: string; trackName?: string; artistName?: string }) =>
          item.wrapperType === 'track' &&
          item.kind === 'song' &&
          item.trackName &&
          item.artistName &&
          artistsShareIdentity(item.artistName, name) &&
          isPureAudioTrack(item.trackName, name)
      )
      .map((item: {
        trackName: string;
        artistName: string;
        collectionName?: string;
        trackTimeMillis?: number;
        artworkUrl100?: string;
        primaryGenreName?: string;
        trackExplicitness?: string;
      }) => ({
        title: cleanTrackTitle(item.trackName),
        artist: item.artistName,
        album: item.collectionName || 'Single',
        duration: Math.round((item.trackTimeMillis || 180000) / 1000),
        artwork: toHighResAppleArt(item.artworkUrl100),
        genre: item.primaryGenreName || matchedItunesArtist?.primaryGenreName || 'Music',
        explicit: item.trackExplicitness === 'explicit',
      }));

    // Keep Deezer popularity order while swapping artwork/album to official Apple Music cover whenever matched
    const deezerTopTracks = (deezerTopJson?.data || [])
      .filter((t: { title?: string }) => t.title && isPureAudioTrack(t.title, name))
      .map((t: {
        title: string;
        duration?: number;
        explicit_lyrics?: boolean;
        artist?: { name?: string };
        album?: { title?: string; cover_xl?: string; cover_big?: string };
      }) => {
        const cleanT = cleanTrackTitle(t.title);
        const artistName = t.artist?.name || matchedDzArtist?.name || name;
        const appleHit = findMatchingItunesMeta({ title: cleanT, artist: artistName }, itunesCatalogTracks);
        return {
          title: cleanT,
          artist: appleHit?.artist || artistName,
          album: appleHit?.album || t.album?.title || 'Single',
          duration: appleHit?.duration || Number(t.duration) || 180,
          artwork: appleHit?.artwork || t.album?.cover_xl || t.album?.cover_big || '',
          genre: appleHit?.genre || matchedItunesArtist?.primaryGenreName || 'Music',
          explicit: Boolean(appleHit?.explicit || t.explicit_lyrics),
        };
      });

    const canonicalTopPool = [...deezerTopTracks, ...itunesCatalogTracks];

    const rankedTracks: TrackItem[] = [];
    const seenTitle = new Set<string>();

    for (const s of canonicalTopPool) {
      const cleanT = cleanTrackTitle(s.title);
      const key = normalizeForMatch(cleanT);
      if (!key || seenTitle.has(key)) continue;
      seenTitle.add(key);

      const playableMatch = streamTracks.find(
        (st) =>
          st.source !== 'piped' &&
          artistsShareIdentity(st.artist, s.artist) &&
          (normalizeForMatch(st.title) === key ||
            normalizeForMatch(st.title).includes(key) ||
            key.includes(normalizeForMatch(st.title))) &&
          (!s.duration || Math.abs(st.duration - s.duration) <= 18)
      );

      rankedTracks.push(
        playableMatch
          ? {
              ...playableMatch,
              artwork: s.artwork || playableMatch.artwork,
              album: s.album || playableMatch.album,
              explicit: Boolean(playableMatch.explicit || s.explicit),
            }
          : {
              id: `resolve:${encodeURIComponent(s.artist)}|${encodeURIComponent(cleanT)}|${Math.round(s.duration || 0)}`,
              title: cleanT,
              artist: s.artist,
              album: s.album,
              duration: s.duration,
              artwork: s.artwork,
              source: 'resolve',
              explicit: Boolean(s.explicit),
              fallbackQuery: `${s.artist} ${cleanT}`,
            }
      );
      if (rankedTracks.length >= 12) break;
    }

    const artistIdentity = matchedItunesArtist?.artistName || matchedDzArtist?.name || name;
    for (const st of streamTracks) {
      if (rankedTracks.length >= 12) break;
      if (!artistsShareIdentity(st.artist, artistIdentity)) continue;
      const key = normalizeForMatch(st.title);
      if (!key || seenTitle.has(key)) continue;
      seenTitle.add(key);
      rankedTracks.push(st);
    }

    const tracksWithAppleArt = await ensureAppleMusicTrackArtwork(rankedTracks, 12);
    const wikiIsWide = Boolean(
      wikiBio?.originalimage?.source &&
        typeof wikiBio?.originalimage?.width === 'number' &&
        typeof wikiBio?.originalimage?.height === 'number' &&
        wikiBio.originalimage.width / Math.max(1, wikiBio.originalimage.height) >= 1.25
    );
    const pinnedPortrait = PINNED_ARTIST_PORTRAITS[nameLower];
    const authenticPortrait =
      pinnedPortrait ||
      matchedDzArtist?.picture_xl ||
      matchedDzArtist?.picture_big ||
      resolvedArtistPortraitRegistry.get(nameLower) ||
      wikiBio?.originalimage?.source ||
      wikiBio?.thumbnail?.source ||
      '';
    if (authenticPortrait && !pinnedPortrait) {
      setBoundedCache(resolvedArtistPortraitRegistry, nameLower, authenticPortrait, 300);
    }
    const portrait =
      authenticPortrait ||
      albums[0]?.artwork ||
      tracksWithAppleArt[0]?.artwork ||
      '';
    const heroBackdrop = portrait || appleEditorialBanner;
    const heroIsWide = Boolean(!pinnedPortrait && !portrait && (appleEditorialBanner || wikiIsWide));

    const isVideoOnlyRelease = (title: string) => /\(video album\)|video album/i.test(title);
    const studioAlbums = albums
      .filter((a) => !a.category || a.category === 'album')
      .sort((a, b) => Number(isVideoOnlyRelease(a.title)) - Number(isVideoOnlyRelease(b.title)));
    const singlesAndEps = albums.filter((a) => a.category === 'single' || a.category === 'ep');
    const liveAlbums = albums.filter((a) => a.category === 'live');
    const compilations = albums.filter((a) => a.category === 'compilation');
    const appearsOn = albums.filter((a) => a.category === 'appears_on');

    const musicVideos = (itunesMvRes?.results || [])
      .filter(
        (mv: { wrapperType?: string; kind?: string; trackName?: string; artistName?: string }) =>
          mv.kind === 'music-video' &&
          mv.trackName &&
          mv.artistName &&
          artistsShareIdentity(mv.artistName, artistIdentity)
      )
      .slice(0, 10)
      .map((mv: {
        trackId?: number;
        trackName: string;
        artistName: string;
        artworkUrl100?: string;
        releaseDate?: string;
        trackTimeMillis?: number;
        previewUrl?: string;
      }) => {
        const cleanMvTitle = cleanTrackTitle(mv.trackName);
        const dur = Math.round((mv.trackTimeMillis || 210000) / 1000);
        return {
          id: `mv-${mv.trackId || encodeURIComponent(cleanMvTitle)}`,
          title: cleanMvTitle,
          artist: mv.artistName,
          artwork: toHighResAppleArt(mv.artworkUrl100),
          year: mv.releaseDate ? String(mv.releaseDate).slice(0, 4) : undefined,
          duration: dur,
          previewUrl: mv.previewUrl || undefined,
          track: {
            id: `resolve:${encodeURIComponent(mv.artistName)}|${encodeURIComponent(cleanMvTitle)}|${dur}`,
            title: cleanMvTitle,
            artist: mv.artistName,
            album: 'Music Video',
            duration: dur,
            artwork: toHighResAppleArt(mv.artworkUrl100),
            source: 'resolve' as const,
            fallbackQuery: `${mv.artistName} ${cleanMvTitle}`,
          },
        };
      });

    const motionVideoUrl =
      musicVideos.find((mv: { previewUrl?: string }) => Boolean(mv.previewUrl))?.previewUrl || undefined;

    const payload = {
      name: matchedItunesArtist?.artistName || matchedDzArtist?.name || name,
      genre: canonicalTopPool[0]?.genre || matchedItunesArtist?.primaryGenreName || 'Music',
      artwork: portrait,
      heroBackdrop,
      heroIsWide,
      motionVideoUrl,
      bio:
        wikiBio?.extract ||
        (lang === 'en'
          ? `Top songs, albums, and essentials from ${name}.`
          : `รวมผลงานเพลงยอดนิยมและอัลบั้มทั้งหมดของ ${name}`),
      albums: studioAlbums.length ? studioAlbums : albums,
      singlesAndEps,
      liveAlbums,
      compilations,
      appearsOn,
      musicVideos,
      tracks: tracksWithAppleArt,
    };

    setBoundedCache(jsonCache, cacheKey, { data: payload, expiresAt: Date.now() + 20 * 60 * 1000 });
    res.json(payload);
  });

  // Full Ordered Album Tracklist
  app.get('/api/album', async (req: Request, res: Response) => {
    const id = String(req.query.id || '').trim();
    const titleHint = String(req.query.title || '').trim();
    const artistHint = String(req.query.artist || '').trim();
    if (!id) return res.status(400).json({ error: 'Missing album id' });

    const cacheKey = `album_v6::${id}`;
    const cached = jsonCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      return res.json(cached.data);
    }

    try {
      const fetchItunesAlbum = async (lookupUrl: string) => {
        try {
          const r = await fetch(lookupUrl, { signal: AbortSignal.timeout(4500) });
          return r.ok ? await r.json() : null;
        } catch {
          return null;
        }
      };

      const extractFromItunes = (json: { results?: Array<Record<string, unknown>> } | null) => {
        const results = Array.isArray(json?.results) ? json.results : [];
        const col = results.find((x) => x.wrapperType === 'collection') as Record<string, unknown> | undefined;
        const songTracks = results.filter((x) => x.wrapperType === 'track' && x.kind === 'song');
        const rawTracks = (
          songTracks.length > 0
            ? songTracks
            : results.filter(
                (x) => x.wrapperType === 'track' && (x.kind === 'music-video' || !x.kind)
              )
        ).sort(
          (a, b) =>
            (Number(a.discNumber) || 1) - (Number(b.discNumber) || 1) ||
            (Number(a.trackNumber) || 0) - (Number(b.trackNumber) || 0)
        );
        return { col, rawTracks };
      };

      let data = await fetchItunesAlbum(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}&entity=song`);
      let extracted = extractFromItunes(data);

      // Always retry Thailand store when US returned 0 tracks (even if collection metadata row existed)
      if (extracted.rawTracks.length === 0) {
        const thData = await fetchItunesAlbum(
          `https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}&entity=song&country=th`
        );
        const thExtracted = extractFromItunes(thData);
        if (thExtracted.rawTracks.length > 0 || !extracted.col) {
          data = thData;
          extracted = thExtracted;
        }
      }

      let col = extracted.col as
        | {
            collectionName?: string;
            artistName?: string;
            artworkUrl100?: string;
            releaseDate?: string;
            primaryGenreName?: string;
          }
        | undefined;
      let rawTracks = extracted.rawTracks as Array<{
        trackNumber?: number;
        trackName: string;
        artistName: string;
        collectionName?: string;
        trackTimeMillis?: number;
        artworkUrl100?: string;
        trackExplicitness?: string;
      }>;

      const resolvedTitle = String(col?.collectionName || titleHint || '').trim();
      const resolvedArtist = String(col?.artistName || artistHint || '').trim();

      // Alternate iTunes album search fallback by title+artist when collectionId yields empty tracks
      if (rawTracks.length === 0 && resolvedTitle) {
        const searchTerm = [resolvedArtist, resolvedTitle].filter(Boolean).join(' ').trim();
        for (const country of ['th', 'us']) {
          const sRes = await fetchItunesAlbum(
            `https://itunes.apple.com/search?term=${encodeURIComponent(searchTerm)}&entity=album&country=${country}&limit=6`
          );
          const albums = (sRes?.results || []) as Array<{ collectionId?: number; collectionName?: string; artistName?: string }>;
          const matchedCol = albums.find((a) => {
            if (!a.collectionId || String(a.collectionId) === id) return false;
            const titleOk =
              normalizeForMatch(a.collectionName || '') === normalizeForMatch(resolvedTitle) ||
              normalizeForMatch(a.collectionName || '').includes(normalizeForMatch(resolvedTitle));
            const artistOk = !resolvedArtist || artistsShareIdentity(a.artistName || '', resolvedArtist);
            return titleOk && artistOk;
          });
          if (matchedCol?.collectionId) {
            const altData = await fetchItunesAlbum(
              `https://itunes.apple.com/lookup?id=${matchedCol.collectionId}&entity=song&country=${country}`
            );
            const altExtracted = extractFromItunes(altData);
            if (altExtracted.rawTracks.length > 0) {
              col = (col || altExtracted.col) as typeof col;
              rawTracks = altExtracted.rawTracks as typeof rawTracks;
              break;
            }
          }
        }
      }

      let albumArtwork = toHighResAppleArt(col?.artworkUrl100);
      let tracks: TrackItem[] = rawTracks.map((t) => {
        const cleanT = cleanTrackTitle(t.trackName);
        const durSec = Math.round((t.trackTimeMillis || 180000) / 1000);
        return {
          id: `resolve:${encodeURIComponent(t.artistName)}|${encodeURIComponent(cleanT)}|${durSec}`,
          title: cleanT,
          artist: t.artistName,
          album: t.collectionName || col?.collectionName || resolvedTitle || 'Album',
          duration: durSec,
          artwork: toHighResAppleArt(t.artworkUrl100) || albumArtwork,
          source: 'resolve',
          explicit: t.trackExplicitness === 'explicit',
          fallbackQuery: `${t.artistName} ${cleanT}`,
          trackNumber: t.trackNumber || 1,
        };
      });

      // Deezer Album API fallback when Apple lookup returned 0 tracks (e.g. indie/regional Thai EPs)
      if (tracks.length === 0 && resolvedTitle) {
        try {
          const dzTerm = [resolvedArtist, resolvedTitle].filter(Boolean).join(' ').trim();
          const dzRes = await fetch(
            `https://api.deezer.com/search/album?q=${encodeURIComponent(dzTerm)}&limit=6`,
            { signal: AbortSignal.timeout(4000) }
          );
          if (dzRes.ok) {
            const dzJson = (await dzRes.json()) as {
              data?: Array<{ id: number; title: string; cover_xl?: string; cover_big?: string; artist?: { name?: string } }>;
            };
            const matchedDz = (dzJson.data || []).find((a) => {
              const tOk =
                normalizeForMatch(a.title || '') === normalizeForMatch(resolvedTitle) ||
                normalizeForMatch(a.title || '').includes(normalizeForMatch(resolvedTitle));
              const aOk = !resolvedArtist || artistsShareIdentity(a.artist?.name || '', resolvedArtist);
              return tOk && aOk;
            });
            if (matchedDz?.id) {
              const trRes = await fetch(`https://api.deezer.com/album/${matchedDz.id}/tracks?limit=100`, {
                signal: AbortSignal.timeout(4000),
              });
              if (trRes.ok) {
                const trJson = (await trRes.json()) as {
                  data?: Array<{
                    title?: string;
                    duration?: number;
                    track_position?: number;
                    explicit_lyrics?: boolean;
                    artist?: { name?: string };
                  }>;
                };
                const dzArt = albumArtwork || matchedDz.cover_xl || matchedDz.cover_big || '';
                if (!albumArtwork) albumArtwork = dzArt;
                tracks = (trJson.data || [])
                  .filter((t) => Boolean(t.title))
                  .map((t, idx) => {
                    const cleanT = cleanTrackTitle(t.title || 'Track');
                    const artName = t.artist?.name || resolvedArtist || 'Artist';
                    const durSec = Number(t.duration) || 180;
                    return {
                      id: `resolve:${encodeURIComponent(artName)}|${encodeURIComponent(cleanT)}|${durSec}`,
                      title: cleanT,
                      artist: artName,
                      album: matchedDz.title || resolvedTitle,
                      duration: durSec,
                      artwork: dzArt,
                      source: 'resolve' as const,
                      explicit: Boolean(t.explicit_lyrics),
                      fallbackQuery: `${artName} ${cleanT}`,
                      trackNumber: t.track_position || idx + 1,
                    };
                  });
              }
            }
          }
        } catch {
          // ignore Deezer fallback error
        }
      }

      if (!col && tracks.length === 0) {
        return res.status(404).json({ error: 'Album not found' });
      }

      const payload = {
        id,
        title: col?.collectionName || tracks[0]?.album || resolvedTitle || 'Album',
        artist: col?.artistName || tracks[0]?.artist || resolvedArtist || '',
        artwork: albumArtwork,
        year: col?.releaseDate ? String(col.releaseDate).slice(0, 4) : undefined,
        genre: col?.primaryGenreName || 'Music',
        tracks,
      };

      if (tracks.length > 0) {
        setBoundedCache(jsonCache, cacheKey, { data: payload, expiresAt: Date.now() + 30 * 60 * 1000 });
      }
      res.json(payload);
    } catch {
      res.status(502).json({ error: 'Album lookup failed' });
    }
  });

  // Direct Embed-Safe YouTube Video Resolver (for Track ID -> Video ID cache & iframe deck fallback)
  app.get('/api/resolve-video', async (req: Request, res: Response) => {
    const id = String(req.query.id || '').trim();
    const q = String(req.query.q || '').trim();
    const artist = String(req.query.artist || '').trim();
    const title = String(req.query.title || '').trim();
    const duration = Number(req.query.duration || 0) || 0;
    const excludeRaw = String(req.query.exclude || '').trim();
    const excludeVideoIds = new Set(
      excludeRaw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /^[a-zA-Z0-9_-]{11}$/.test(s))
    );

    if (!id && !q && !title) {
      return res.status(400).json({ ok: false, error: 'Missing track metadata' });
    }

    const found = await resolveEmbedCandidatesForTrack({
      id,
      q,
      artist,
      title,
      duration,
      excludeVideoIds,
    });
    if (!found) {
      return res.json({ ok: false, videoId: null, fallbackVideoIds: [] });
    }
    return res.json({
      ok: true,
      videoId: found.videoId,
      fallbackVideoIds: found.fallbackVideoIds,
      duration: found.duration,
      title: found.title,
      artist: found.artist,
    });
  });

  // Stream Resolver & Same-Origin Range Proxy
  app.get('/api/stream', async (req: Request, res: Response) => {
    const id = String(req.query.id || '').trim();
    const q = String(req.query.q || '').trim();
    const excludeRaw = String(req.query.exclude || '').trim();
    const excludeVideoIds = new Set(
      excludeRaw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /^[a-zA-Z0-9_-]{11}$/.test(s))
    );
    if (!id) return res.status(400).json({ error: 'Missing track id' });

    const resolved = await resolveStreamForTrack(id, q || undefined);
    if (resolved) {
      return res.json({
        id,
        mimeType: resolved.mimeType,
        resolvedFrom: resolved.resolvedFrom,
        proxyUrl: `/api/audio-proxy?id=${encodeURIComponent(id)}&q=${encodeURIComponent(q)}`,
      });
    }

    const embedFallback = await resolveEmbedCandidatesForTrack({
      id,
      q: q || undefined,
      excludeVideoIds,
    });
    if (embedFallback) {
      return res.json({
        id,
        embedOnly: true,
        resolvedFrom: 'youtube-embed',
        videoId: embedFallback.videoId,
        fallbackVideoIds: embedFallback.fallbackVideoIds,
        duration: embedFallback.duration,
      });
    }

    return res.status(404).json({ error: 'Stream unavailable' });
  });

  async function resolveHlsAudioBuffer(m3u8Url: string, defaultMimeType: string): Promise<{ buf: Buffer; mimeType: string } | null> {
    const cachedBuf = hlsBufferCache.get(m3u8Url);
    if (cachedBuf && Date.now() < cachedBuf.expiresAt) {
      return { buf: cachedBuf.buf, mimeType: cachedBuf.mimeType };
    }

    const safePlaylistUrl = await validateExternalUrl(m3u8Url, ALLOWED_AUDIO_SUFFIXES);
    if (!safePlaylistUrl) return null;

    const playlistRes = await fetch(safePlaylistUrl.toString(), {
      headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(8000),
    });
    if (!playlistRes.ok) return null;
    const m3u8Text = await playlistRes.text();
    if (!/#EXTM3U/i.test(m3u8Text)) return null;

    const mapMatch = m3u8Text.match(/#EXT-X-MAP:URI="([^"]+)"/i);
    const segmentLines = m3u8Text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));

    const rawParts = mapMatch?.[1] ? [mapMatch[1], ...segmentLines] : segmentLines;
    if (!rawParts.length || rawParts.length > 260) return null;

    const validatedUrls: string[] = [];
    for (const part of rawParts) {
      const absUrl = new URL(part, safePlaylistUrl.toString()).toString();
      const safePart = await validateExternalUrl(absUrl, ALLOWED_AUDIO_SUFFIXES);
      if (!safePart) return null;
      validatedUrls.push(safePart.toString());
    }

    const buffers: Buffer[] = new Array(validatedUrls.length);
    let totalBytes = 0;
    const MAX_HLS_BYTES = 28 * 1024 * 1024;
    const batchSize = 6;
    for (let i = 0; i < validatedUrls.length; i += batchSize) {
      const batch = validatedUrls.slice(i, i + batchSize);
      const fetched = await Promise.all(
        batch.map(async (u, offset) => {
          const r = await fetch(u, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36' },
            signal: AbortSignal.timeout(10000),
          });
          if (!r.ok) throw new Error(`Segment HTTP ${r.status}`);
          return { idx: i + offset, buf: Buffer.from(await r.arrayBuffer()) };
        })
      );
      for (const item of fetched) {
        totalBytes += item.buf.length;
        if (totalBytes > MAX_HLS_BYTES) return null;
        buffers[item.idx] = item.buf;
      }
    }

    const combined = Buffer.concat(buffers);
    const mimeType = defaultMimeType || 'audio/mp4';
    setBoundedCache(hlsBufferCache, m3u8Url, { buf: combined, mimeType, expiresAt: Date.now() + 20 * 60 * 1000 }, 10);
    return { buf: combined, mimeType };
  }

  app.get('/api/audio-proxy', async (req: Request, res: Response) => {
    const id = String(req.query.id || '').trim();
    const q = String(req.query.q || '').trim();
    if (!id) return res.status(400).send('Missing track id');

    const resolved = await resolveStreamForTrack(id, q || undefined);
    if (!resolved) return res.status(404).send('Stream unavailable');

    const safeUrl = await validateExternalUrl(resolved.url, ALLOWED_AUDIO_SUFFIXES);
    if (!safeUrl) return res.status(403).send('Blocked upstream URL');

    try {
      if (resolved.isHls || safeUrl.pathname.endsWith('.m3u8')) {
        const hlsData = await resolveHlsAudioBuffer(safeUrl.toString(), resolved.mimeType);
        if (!hlsData) {
          streamCache.delete(id);
          return res.status(502).send('HLS stream unavailable');
        }
        const total = hlsData.buf.length;
        res.setHeader('Content-Type', hlsData.mimeType);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cache-Control', 'public, max-age=900');

        const rangeHeader = String(req.headers.range || '');
        const rangeMatch = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
        if (rangeMatch) {
          const start = rangeMatch[1] ? Number(rangeMatch[1]) : 0;
          const end = rangeMatch[2] ? Math.min(total - 1, Number(rangeMatch[2])) : total - 1;
          if (Number.isNaN(start) || Number.isNaN(end) || start >= total || start > end) {
            res.setHeader('Content-Range', `bytes */${total}`);
            return res.status(416).end();
          }
          const slice = hlsData.buf.subarray(start, end + 1);
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
          res.setHeader('Content-Length', String(slice.length));
          return res.send(slice);
        }
        res.setHeader('Content-Length', String(total));
        return res.status(200).send(hlsData.buf);
      }

      const headers: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36',
      };
      if (req.headers.range) headers['Range'] = String(req.headers.range);

      const upstream = await fetch(safeUrl.toString(), {
        headers,
        signal: AbortSignal.timeout(15000),
      });

      if (!upstream.ok && upstream.status !== 206) {
        streamCache.delete(id);
        return res.status(upstream.status).send('Upstream audio error');
      }

      res.status(upstream.status);
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      if (!upstream.headers.get('accept-ranges')) {
        res.setHeader('Accept-Ranges', 'bytes');
      }
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'public, max-age=900');

      if (!upstream.body) return res.end();
      const reader = upstream.body.getReader();
      req.on('close', () => {
        reader.cancel().catch(() => {});
      });

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!res.writableEnded) res.write(Buffer.from(value));
      }
      res.end();
    } catch {
      if (!res.headersSent) res.status(502).send('Stream proxy interrupted');
      else res.end();
    }
  });

  // SSRF-Safe Artwork Proxy with in-flight deduplication and expanded binary cache
  const artworkBinaryCache = new Map<string, { buf: Buffer; contentType: string; expiresAt: number }>();
  const artworkInFlight = new Map<string, Promise<{ status: number; buf?: Buffer; contentType?: string }>>();

  app.get('/api/artwork', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl) return res.status(400).send('Missing url');

    const safeUrl = await validateExternalUrl(rawUrl, ALLOWED_ARTWORK_SUFFIXES);
    if (!safeUrl) return res.status(403).send('Disallowed artwork host');

    const cacheKey = safeUrl.toString();
    const cached = artworkBinaryCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
      return res.send(cached.buf);
    }

    let pending = artworkInFlight.get(cacheKey);
    if (!pending) {
      pending = (async () => {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const upstream = await fetch(cacheKey, {
              headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36' },
              signal: AbortSignal.timeout(8500),
            });
            if (!upstream.ok) {
              if (upstream.status >= 500 && attempt === 0) continue;
              return { status: upstream.status };
            }
            const contentType = upstream.headers.get('content-type') || 'image/jpeg';
            if (!contentType.startsWith('image/')) return { status: 415 };

            const buf = Buffer.from(await upstream.arrayBuffer());
            if (buf.length > 0 && buf.length <= 2 * 1024 * 1024) {
              if (artworkBinaryCache.size >= 550) {
                const oldestKey = artworkBinaryCache.keys().next().value;
                if (oldestKey) artworkBinaryCache.delete(oldestKey);
              }
              artworkBinaryCache.set(cacheKey, {
                buf,
                contentType,
                expiresAt: Date.now() + 60 * 60 * 1000,
              });
            }
            return { status: 200, buf, contentType };
          } catch {
            if (attempt === 0) {
              await new Promise((r) => setTimeout(r, 150));
            }
          }
        }
        return { status: 502 };
      })().finally(() => {
        artworkInFlight.delete(cacheKey);
      });
      artworkInFlight.set(cacheKey, pending);
    }

    const result = await pending;
    if (result.status !== 200 || !result.buf) {
      return res.status(result.status).send('Artwork fetch failed');
    }
    res.setHeader('Content-Type', result.contentType || 'image/jpeg');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    return res.send(result.buf);
  });

  // High-Resolution 4K 60fps Music Video Stream Resolver (Piped / Invidious Adaptive + Preview Fallback)
  interface MvStreamCandidateServer {
    id: string;
    qualityLabel: string;
    height: number;
    fps: number;
    codec: string;
    mimeType: string;
    videoUrl: string;
    audioUrl?: string;
    videoOnly: boolean;
    bitrate?: number;
  }

  function parseHeightFromQuality(label: string): number {
    const m = label.match(/(\d{3,4})p/i);
    return m ? Number(m[1]) : 0;
  }

  async function findMvVideoId(title: string, artist: string): Promise<string | null> {
    const q = `${artist} ${title} official music video`.trim();
    const normTitle = normalizeForMatch(cleanTrackTitle(title));
    const normArtist = normalizeForMatch(artist.split(/,|feat\.|ft\.|&/i)[0].trim());

    for (const base of PIPED_INSTANCES) {
      try {
        const res = await fetch(`${base}/search?q=${encodeURIComponent(q)}&filter=videos`, {
          signal: AbortSignal.timeout(3800),
        });
        if (!res.ok) continue;
        const json = await res.json();
        const items: Array<{ url?: string; title?: string; uploaderName?: string; duration?: number }> = json?.items || [];
        const scored = items
          .map((item) => {
            const match = item.url?.match(/v=([a-zA-Z0-9_-]{11})/);
            if (!match?.[1]) return null;
            const rawT = item.title || '';
            const nT = normalizeForMatch(rawT);
            const nU = normalizeForMatch(item.uploaderName || '');
            let score = 0;
            if (normTitle && nT.includes(normTitle)) score += 60;
            if (normArtist && (nU.includes(normArtist) || nT.includes(normArtist))) score += 45;
            if (/official\s*(music\s*)?video|m\/v|\bmv\b/i.test(rawT)) score += 35;
            if (/reaction|review|karaoke|instrumental|cover|nightcore|slowed|reverb|8d|lyric/i.test(rawT)) score -= 80;
            const dur = Number(item.duration) || 0;
            if (dur > 60 && dur < 600) score += 15;
            return { videoId: match[1], score };
          })
          .filter((x): x is { videoId: string; score: number } => Boolean(x && x.score >= 45))
          .sort((a, b) => b.score - a.score);
        if (scored[0]?.videoId) return scored[0].videoId;
      } catch {
        // try next Piped instance
      }
    }

    for (const base of INVIDIOUS_INSTANCES) {
      try {
        const res = await fetch(`${base}/api/v1/search?q=${encodeURIComponent(q)}&type=video`, {
          signal: AbortSignal.timeout(3800),
        });
        if (!res.ok) continue;
        const items: Array<{ videoId?: string; title?: string; author?: string; lengthSeconds?: number }> =
          await res.json();
        const scored = (Array.isArray(items) ? items : [])
          .map((item) => {
            if (!item.videoId) return null;
            const rawT = item.title || '';
            const nT = normalizeForMatch(rawT);
            const nU = normalizeForMatch(item.author || '');
            let score = 0;
            if (normTitle && nT.includes(normTitle)) score += 60;
            if (normArtist && (nU.includes(normArtist) || nT.includes(normArtist))) score += 45;
            if (/official\s*(music\s*)?video|m\/v|\bmv\b/i.test(rawT)) score += 35;
            if (/reaction|review|karaoke|instrumental|cover|nightcore|slowed|reverb|8d|lyric/i.test(rawT)) score -= 80;
            const dur = Number(item.lengthSeconds) || 0;
            if (dur > 60 && dur < 600) score += 15;
            return { videoId: item.videoId, score };
          })
          .filter((x): x is { videoId: string; score: number } => Boolean(x && x.score >= 45))
          .sort((a, b) => b.score - a.score);
        if (scored[0]?.videoId) return scored[0].videoId;
      } catch {
        // next Invidious instance
      }
    }
    return null;
  }

  app.get('/api/mv-streams', async (req: Request, res: Response) => {
    const title = String(req.query.title || '').trim();
    const artist = String(req.query.artist || '').trim();
    const explicitVideoId = String(req.query.videoId || '').trim();
    const previewUrl = String(req.query.previewUrl || '').trim();

    if (!title && !explicitVideoId) {
      return res.json({ ok: false, streams: [], reason: 'Missing MV metadata' });
    }

    const cacheKey = `mv_v1::${explicitVideoId || `${normalizeForMatch(title)}::${normalizeForMatch(artist)}`}`;
    const cached = jsonCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      return res.json(cached.data);
    }

    try {
      const videoId = /^[a-zA-Z0-9_-]{11}$/.test(explicitVideoId)
        ? explicitVideoId
        : await findMvVideoId(title, artist);

      const collected: MvStreamCandidateServer[] = [];
      let resolvedDuration = 0;

      if (videoId) {
        for (const base of PIPED_INSTANCES) {
          try {
            const upstream = await fetch(`${base}/streams/${videoId}`, { signal: AbortSignal.timeout(4500) });
            if (!upstream.ok) continue;
            const json = await upstream.json();
            if (json?.duration) resolvedDuration = Number(json.duration) || 0;

            const audioStreams: Array<{ url?: string; mimeType?: string; bitrate?: number }> =
              Array.isArray(json?.audioStreams) ? json.audioStreams : [];
            const bestAudio =
              audioStreams
                .filter((a) => a.url && /audio\/mp4/i.test(a.mimeType || ''))
                .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0] ||
              audioStreams.filter((a) => a.url).sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];

            const proxiedAudioUrl = bestAudio?.url
              ? `/api/video-proxy?url=${encodeURIComponent(bestAudio.url)}`
              : undefined;

            const videoStreams: Array<{
              url?: string;
              quality?: string;
              height?: number;
              fps?: number;
              codec?: string;
              mimeType?: string;
              videoOnly?: boolean;
              bitrate?: number;
            }> = Array.isArray(json?.videoStreams) ? json.videoStreams : [];

            for (const v of videoStreams) {
              if (!v.url) continue;
              const mime = (v.mimeType || 'video/mp4').split(';')[0].trim();
              if (!/^video\/(mp4|webm)/i.test(mime)) continue;
              const h = Number(v.height) || parseHeightFromQuality(v.quality || '');
              if (h < 360 || h > 2160) continue;
              const fps = Number(v.fps) || (/(60|50)/.test(v.quality || '') ? 60 : 30);
              const videoOnly = Boolean(v.videoOnly);
              if (videoOnly && !proxiedAudioUrl) continue;

              const label = `${h}p${fps >= 50 ? fps : ''}`;
              collected.push({
                id: `${h}_${fps}_${mime}_${videoOnly ? 'vo' : 'mx'}`,
                qualityLabel: h >= 2160 ? `4K ${label}` : label,
                height: h,
                fps,
                codec: v.codec || (mime.includes('mp4') ? 'h264/av1' : 'vp9'),
                mimeType: mime,
                videoUrl: `/api/video-proxy?url=${encodeURIComponent(v.url)}`,
                audioUrl: videoOnly ? proxiedAudioUrl : undefined,
                videoOnly,
                bitrate: v.bitrate,
              });
            }
            if (collected.length > 0) break;
          } catch {
            // next Piped instance
          }
        }

        if (collected.length === 0) {
          for (const base of INVIDIOUS_INSTANCES) {
            try {
              const upstream = await fetch(`${base}/api/v1/videos/${videoId}`, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36' },
                signal: AbortSignal.timeout(4500),
              });
              if (!upstream.ok) continue;
              const json = await upstream.json();
              if (json?.lengthSeconds) resolvedDuration = Number(json.lengthSeconds) || 0;

              const adaptive: Array<{
                url?: string;
                type?: string;
                qualityLabel?: string;
                fps?: number;
                bitrate?: string;
                encoding?: string;
              }> = Array.isArray(json?.adaptiveFormats) ? json.adaptiveFormats : [];
              const formatStreams: Array<{
                url?: string;
                type?: string;
                qualityLabel?: string;
                fps?: number;
              }> = Array.isArray(json?.formatStreams) ? json.formatStreams : [];

              const audioFormats = adaptive
                .filter((a) => a.url && a.type?.startsWith('audio/'))
                .sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0));
              const bestAudio = audioFormats.find((a) => a.type?.includes('audio/mp4')) || audioFormats[0];
              const proxiedAudioUrl = bestAudio?.url
                ? `/api/video-proxy?url=${encodeURIComponent(bestAudio.url)}`
                : undefined;

              for (const f of formatStreams) {
                if (!f.url) continue;
                const mime = (f.type || 'video/mp4').split(';')[0].trim();
                const h = parseHeightFromQuality(f.qualityLabel || '') || 720;
                const fps = Number(f.fps) || 30;
                collected.push({
                  id: `inv_mx_${h}_${fps}`,
                  qualityLabel: `${h}p${fps >= 50 ? fps : ''}`,
                  height: h,
                  fps,
                  codec: 'mp4',
                  mimeType: mime,
                  videoUrl: `/api/video-proxy?url=${encodeURIComponent(f.url)}`,
                  videoOnly: false,
                });
              }

              for (const f of adaptive) {
                if (!f.url || !f.type?.startsWith('video/') || !proxiedAudioUrl) continue;
                const mime = f.type.split(';')[0].trim();
                if (!/^video\/(mp4|webm)/i.test(mime)) continue;
                const h = parseHeightFromQuality(f.qualityLabel || '');
                if (h < 360 || h > 2160) continue;
                const fps = Number(f.fps) || (/(60|50)/.test(f.qualityLabel || '') ? 60 : 30);
                collected.push({
                  id: `inv_${h}_${fps}_${mime}`,
                  qualityLabel: h >= 2160 ? `4K ${h}p${fps >= 50 ? fps : ''}` : `${h}p${fps >= 50 ? fps : ''}`,
                  height: h,
                  fps,
                  codec: f.encoding || (mime.includes('mp4') ? 'avc1' : 'vp9'),
                  mimeType: mime,
                  videoUrl: `/api/video-proxy?url=${encodeURIComponent(f.url)}`,
                  audioUrl: proxiedAudioUrl,
                  videoOnly: true,
                  bitrate: Number(f.bitrate || 0) || undefined,
                });
              }

              if (collected.length > 0) break;
            } catch {
              // next Invidious
            }
          }
        }
      }

      // Deduplicate preferring MP4/H264+VP9 highest fps per resolution tier, sorted highest first (4K 60fps at top)
      const byTier = new Map<string, MvStreamCandidateServer>();
      for (const s of collected) {
        const tierKey = `${s.height}p${s.fps >= 50 ? '60' : '30'}`;
        const prev = byTier.get(tierKey);
        const sScore = (s.mimeType === 'video/mp4' ? 20 : 10) + (s.videoOnly ? 5 : 12);
        const prevScore = prev ? (prev.mimeType === 'video/mp4' ? 20 : 10) + (prev.videoOnly ? 5 : 12) : -1;
        if (!prev || sScore > prevScore) {
          byTier.set(tierKey, s);
        }
      }

      const sortedStreams = Array.from(byTier.values()).sort((a, b) => {
        if (b.height !== a.height) return b.height - a.height;
        return b.fps - a.fps;
      });

      const payload = {
        ok: sortedStreams.length > 0 || Boolean(previewUrl),
        videoId: videoId || undefined,
        duration: resolvedDuration || undefined,
        streams: sortedStreams,
        fallbackPreviewUrl: previewUrl || undefined,
      };
      setBoundedCache(jsonCache, cacheKey, { data: payload, expiresAt: Date.now() + 20 * 60 * 1000 });
      return res.json(payload);
    } catch {
      return res.json({
        ok: Boolean(previewUrl),
        streams: [],
        fallbackPreviewUrl: previewUrl || undefined,
        reason: 'Unable to resolve adaptive MV streams',
      });
    }
  });

  // Range-capable SSRF-Safe Video/Audio Proxy for High-FPS Music Videos
  app.get('/api/video-proxy', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl) return res.status(400).send('Missing video url');

    const safeUrl = await validateExternalUrl(rawUrl, ALLOWED_VIDEO_SUFFIXES);
    if (!safeUrl) return res.status(403).send('Blocked video host');

    try {
      const headers: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      };
      if (req.headers.range) headers['Range'] = String(req.headers.range);

      const upstream = await fetch(safeUrl.toString(), {
        headers,
        signal: AbortSignal.timeout(18000),
      });

      if (!upstream.ok && upstream.status !== 206) {
        return res.status(upstream.status).send('Upstream video error');
      }

      const contentType = upstream.headers.get('content-type') || 'video/mp4';
      if (!/^(video|audio|application\/octet-stream)/i.test(contentType)) {
        return res.status(415).send('Unsupported media type');
      }

      res.status(upstream.status);
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      if (!upstream.headers.get('accept-ranges')) {
        res.setHeader('Accept-Ranges', 'bytes');
      }
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'public, max-age=1800');

      if (!upstream.body) return res.end();
      const reader = upstream.body.getReader();
      req.on('close', () => {
        reader.cancel().catch(() => {});
      });

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!res.writableEnded) res.write(Buffer.from(value));
      }
      res.end();
    } catch {
      if (!res.headersSent) res.status(502).send('Video stream proxy interrupted');
      else res.end();
    }
  });

  // High-Accuracy Synced Lyrics Endpoint (supports alt=<n> switching & q=<customQuery> override)
  app.get('/api/lyrics', async (req: Request, res: Response) => {
    const title = String(req.query.title || '').trim();
    const artist = String(req.query.artist || '').trim();
    const duration = Number(req.query.duration || 0);
    const alt = Number(req.query.alt || 0);
    const customQuery = String(req.query.q || '').trim();
    if (!title && !customQuery) {
      return res.json({ mode: 'none', source: 'none', lines: [], detectedLang: 'other', altCount: 0, altIndex: 0 });
    }
    const lyrics = await fetchLyrics(title, artist, duration, alt, customQuery);
    res.json(lyrics);
  });

  // Lyrics Translation Endpoint (EN -> TH, KO/JA -> EN/TH) with caching & local fallback
  app.post('/api/lyrics/translate', async (req: Request, res: Response) => {
    const rawLines = Array.isArray(req.body?.lines) ? req.body.lines : [];
    const targetLang = req.body?.targetLang === 'en' ? 'en' : 'th';
    const sourceLang = typeof req.body?.sourceLang === 'string' ? req.body.sourceLang : 'auto';
    const lines = rawLines
      .slice(0, 140)
      .map((line: unknown) => (typeof line === 'string' ? line.trim().slice(0, 320) : ''))
      .filter((line: string) => line.length > 0);

    if (!lines.length) {
      return res.json({ targetLang, translations: [] });
    }

    const payloadDigest = crypto
      .createHash('sha1')
      .update(`${targetLang}::${sourceLang}::${lines.join('\n')}`)
      .digest('hex');
    const cacheKey = `tr_v1::${payloadDigest}`;
    const cached = jsonCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      return res.json(cached.data);
    }

    const effectiveSourceLang: DetectedLyricLang =
      sourceLang === 'en' || sourceLang === 'ko' || sourceLang === 'ja' || sourceLang === 'th' || sourceLang === 'other'
        ? sourceLang
        : detectLyricLanguage(lines);

    let translations: string[] = [];

    // 1. Try public Google Translate endpoint in safe line-preserving chunks
    try {
      const chunkSize = 25;
      const chunks: string[][] = [];
      for (let i = 0; i < lines.length; i += chunkSize) {
        chunks.push(lines.slice(i, i + chunkSize));
      }

      const translatedChunks = await Promise.all(
        chunks.map(async (chunk) => {
          const joined = chunk.join('\n');
          const sl = ['en', 'ko', 'ja', 'th'].includes(sourceLang) ? sourceLang : 'auto';
          const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
            sl
          )}&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(joined)}`;
          const upstream = await fetch(url, { signal: AbortSignal.timeout(4000) });
          if (!upstream.ok) return null;
          const json = await upstream.json();
          const segments = Array.isArray(json?.[0]) ? json[0] : [];
          const combinedText = segments
            .map((seg: unknown) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
            .join('');
          const splitLines = combinedText.split(/\r?\n/);
          if (splitLines.length !== chunk.length) {
            // Fall back to per-chunk fallback when upstream collapses line breaks
            return fallbackTranslateLines(chunk, effectiveSourceLang, targetLang);
          }
          return splitLines.map((s) => s.trim());
        })
      );

      if (translatedChunks.every((c) => Array.isArray(c) && c.length > 0)) {
        translations = translatedChunks.flat() as string[];
      }
    } catch {
      // ignore network failure and use fallback dictionary
    }

    // 2. Fallback / patch any empty lines with local phrase dictionary
    const localFallbacks = fallbackTranslateLines(lines, effectiveSourceLang, targetLang);
    if (translations.length !== lines.length) {
      translations = localFallbacks;
    } else {
      translations = translations.map((tr, i) => (tr && tr.trim() ? tr.trim() : localFallbacks[i] || ''));
    }

    const result = { targetLang, translations };
    setBoundedCache(jsonCache, cacheKey, { data: result, expiresAt: Date.now() + 12 * 60 * 60 * 1000 });
    res.json(result);
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, watch: null },
      appType: 'spa',
    });

    // HMR is disabled behind the Cloud Run preview proxy; serve a WebSocket-free @vite/client shim
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const parsed = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (parsed.search ? "&" + parsed.search.slice(1) : "") + (parsed.hash || "");
}
export class ErrorOverlay extends HTMLElement {
  close() {
    this.remove();
  }
}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (base === 'version.json' || base === 'sw.js' || base === 'registerSW.js') {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Heaven Music server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
