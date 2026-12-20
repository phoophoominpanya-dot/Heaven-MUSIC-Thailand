import type { AlbumSummary, ArtistProfile, TrackItem } from '../types/music';
import { fetchArtistBioClient } from './clientCatalog';

const ITUNES_SEARCH_URL = 'https://itunes.apple.com/search';
const ITUNES_LOOKUP_URL = 'https://itunes.apple.com/lookup';
const SAAVN_API = 'https://jiosaavn-api-privatecvc2.vercel.app';
const DEEZER_SEARCH_ARTIST_URL = 'https://api.deezer.com/search/artist';
const AUDIODB_SEARCH_URL = 'https://www.theaudiodb.com/api/v1/json/2/search.php';

export interface RealArtistPhotoResult {
  url: string;
  isWide: boolean;
  source: 'deezer' | 'wikipedia' | 'theaudiodb';
}

const realPhotoCache = new Map<string, { ts: number; result: RealArtistPhotoResult | null }>();
const REAL_PHOTO_HIT_TTL = 1000 * 60 * 60 * 6; // 6 hours
const REAL_PHOTO_MISS_TTL = 1000 * 60 * 5; // 5 minutes

function toHighResArtwork(url?: string): string {
  if (!url) return '';
  const https = url.trim().replace(/^http:\/\//i, 'https://');
  return https
    .replace(/\/\d+x\d+bb(\.[a-z0-9]+)$/i, '/600x600bb$1')
    .replace(/\/\d+x\d+([-.])/i, '/600x600$1');
}

function normalizeArtistMatchKey(name?: string): string {
  return (name || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\u0E00-\u0E7F]+/gi, ' ')
    .trim();
}

function isValidDeezerArtistPhoto(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  // Reject Deezer's blank/default silhouette URLs
  if (/\/images\/artist\/\/|\bdefault\b|\/artist\/0x|\/artist\/[0-9a-f]{32}\/\d+x\d+.*\/blank/i.test(trimmed)) {
    return false;
  }
  return true;
}

function isValidWikiImage(url?: string): boolean {
  if (!url) return false;
  const lower = url.trim().toLowerCase();
  if (!/^https?:\/\//.test(lower)) return false;
  if (lower.endsWith('.svg') || lower.includes('.svg/') || lower.includes('no_image') || lower.includes('flag_of')) {
    return false;
  }
  return true;
}

function upgradeWikiThumb(url: string): string {
  return url.replace(/\/(\d+)px-([^/]+)$/i, (_m, size, name) => {
    const num = Number(size);
    return Number.isFinite(num) && num < 960 ? `/1000px-${name}` : `/${size}px-${name}`;
  });
}

/**
 * Returns true if the URL appears to be an authentic artist portrait/editorial image
 * rather than a square album cover (e.g., iTunes `image/thumb/Music...`).
 */
export function isLikelyRealArtistPhotoUrl(url?: string | null): boolean {
  if (!url) return false;
  const lower = url.trim().toLowerCase();
  if (!/^https?:\/\//.test(lower)) return false;
  if (lower.includes('dzcdn.net/images/artist/') || lower.includes('deezer.com/artist/')) {
    return isValidDeezerArtistPhoto(url);
  }
  if (lower.includes('wikimedia.org/') || lower.includes('wikipedia.org/')) {
    return isValidWikiImage(url);
  }
  if (lower.includes('theaudiodb.com/images/media/artist/')) {
    return true;
  }
  if (lower.includes('mzstatic.com/image/thumb/features') || lower.includes('mzstatic.com/image/thumb/amg')) {
    return true;
  }
  return false;
}

interface DeezerArtistItem {
  id?: number;
  name?: string;
  nb_fan?: number;
  picture_xl?: string;
  picture_big?: string;
  picture_medium?: string;
}

function pickBestDeezerArtistPhoto(items: DeezerArtistItem[], targetName: string): RealArtistPhotoResult | null {
  if (!Array.isArray(items) || items.length === 0) return null;
  const targetKey = normalizeArtistMatchKey(targetName);
  const scored = items
    .map((item) => {
      const candidateName = (item.name || '').trim();
      const candKey = normalizeArtistMatchKey(candidateName);
      const url = (item.picture_xl || item.picture_big || item.picture_medium || '').trim().replace(/^http:\/\//i, 'https://');
      if (!isValidDeezerArtistPhoto(url)) return null;
      let score = 0;
      if (candKey && targetKey && candKey === targetKey) score += 1000;
      else if (candKey && targetKey && (candKey.includes(targetKey) || targetKey.includes(candKey))) score += 450;
      else return null; // avoid returning unrelated artists
      // Prefer picture_xl & popular verified artist entry
      if (item.picture_xl && url === item.picture_xl.replace(/^http:\/\//i, 'https://')) score += 100;
      score += Math.min(200, Math.log10(Math.max(10, Number(item.nb_fan || 0))) * 30);
      return { url, score };
    })
    .filter((x): x is { url: string; score: number } => Boolean(x))
    .sort((a, b) => b.score - a.score);

  if (!scored[0]) return null;
  return { url: scored[0].url, isWide: false, source: 'deezer' };
}

function fetchDeezerArtistJsonp(query: string, timeoutMs = 4500): Promise<DeezerArtistItem[]> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return Promise.resolve([]);
  }
  return new Promise((resolve) => {
    const cbName = `__hmDzCb_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
    const script = document.createElement('script');
    const win = window as unknown as Record<string, unknown>;
    let done = false;

    const cleanup = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      try {
        delete win[cbName];
      } catch {
        win[cbName] = undefined;
      }
      script.remove();
    };

    const timer = window.setTimeout(() => {
      cleanup();
      resolve([]);
    }, timeoutMs);

    win[cbName] = (payload: { data?: DeezerArtistItem[] }) => {
      const data = Array.isArray(payload?.data) ? payload.data : [];
      cleanup();
      resolve(data);
    };

    script.onerror = () => {
      cleanup();
      resolve([]);
    };
    script.async = true;
    script.src = `${DEEZER_SEARCH_ARTIST_URL}?q=${encodeURIComponent(query)}&limit=6&output=jsonp&callback=${cbName}`;
    document.head.appendChild(script);
  });
}

async function fetchDeezerArtistPhoto(cleanName: string): Promise<RealArtistPhotoResult | null> {
  // 1. Direct JSONP (CORS-free in browsers, no third-party proxy dependency)
  if (typeof document !== 'undefined') {
    const jsonpItems = await fetchDeezerArtistJsonp(cleanName, 4500);
    const jsonpHit = pickBestDeezerArtistPhoto(jsonpItems, cleanName);
    if (jsonpHit) return jsonpHit;
  }

  // 2. Fallback via public CORS proxies (works in Node/Electron/restricted CSP)
  const rawTarget = `${DEEZER_SEARCH_ARTIST_URL}?q=${encodeURIComponent(cleanName)}&limit=6`;
  const proxies = [
    `https://corsproxy.io/?url=${encodeURIComponent(rawTarget)}`,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(rawTarget)}`,
  ];

  for (const proxyUrl of proxies) {
    try {
      const res = await fetch(proxyUrl, { signal: AbortSignal.timeout(4500) });
      if (!res.ok) continue;
      const json = (await res.json()) as { data?: DeezerArtistItem[] };
      const hit = pickBestDeezerArtistPhoto(json?.data || [], cleanName);
      if (hit) return hit;
    } catch {
      // try next proxy
    }
  }
  return null;
}

interface WikiSummaryPayload {
  type?: string;
  title?: string;
  description?: string;
  extract?: string;
  originalimage?: { source?: string; width?: number; height?: number };
  thumbnail?: { source?: string; width?: number; height?: number };
}

function isLikelyMusicWikiSummary(data: WikiSummaryPayload): boolean {
  if (!data || data.type === 'disambiguation') return false;
  const hay = `${data.description || ''} ${data.extract || ''}`.toLowerCase();
  if (!hay.trim()) return true;
  return /singer|musician|rapper|band|group|artist|songwriter|producer|dj|vocalist|pop|rock|hip hop|indie|music|นักร้อง|ศิลปิน|วงดนตรี|แร็ปเปอร์|นักดนตรี/.test(
    hay
  );
}

async function fetchWikipediaArtistPhoto(cleanName: string): Promise<RealArtistPhotoResult | null> {
  const baseSlug = cleanName.trim().replace(/\s+/g, '_');
  if (!baseSlug) return null;
  const candidates = [
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(baseSlug)}`,
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(`${baseSlug}_(singer)`)}`,
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(`${baseSlug}_(band)`)}`,
    `https://th.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(baseSlug)}`,
  ];

  for (const url of candidates) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) continue;
      const data = (await res.json()) as WikiSummaryPayload;
      if (!isLikelyMusicWikiSummary(data)) continue;
      const orig = data.originalimage?.source;
      const thumb = data.thumbnail?.source;
      if (isValidWikiImage(orig)) {
        const w = data.originalimage?.width || 0;
        const h = data.originalimage?.height || 0;
        return {
          url: orig!.trim().replace(/^http:\/\//i, 'https://'),
          isWide: w > 0 && h > 0 && w / h >= 1.25,
          source: 'wikipedia',
        };
      }
      if (isValidWikiImage(thumb)) {
        const w = data.thumbnail?.width || 0;
        const h = data.thumbnail?.height || 0;
        return {
          url: upgradeWikiThumb(thumb!.trim().replace(/^http:\/\//i, 'https://')),
          isWide: w > 0 && h > 0 && w / h >= 1.25,
          source: 'wikipedia',
        };
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

async function fetchAudioDbArtistPhoto(cleanName: string): Promise<RealArtistPhotoResult | null> {
  try {
    const res = await fetch(`${AUDIODB_SEARCH_URL}?s=${encodeURIComponent(cleanName)}`, {
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      artists?: Array<{
        strArtist?: string;
        strArtistThumb?: string;
        strArtistFanart?: string;
        strArtistWideThumb?: string;
      }>;
    };
    const first = json?.artists?.[0];
    if (!first) return null;
    const fanart = (first.strArtistFanart || first.strArtistWideThumb || '').trim();
    const thumb = (first.strArtistThumb || '').trim();
    if (thumb && /^https?:\/\//i.test(thumb)) {
      return { url: thumb.replace(/^http:\/\//i, 'https://'), isWide: false, source: 'theaudiodb' };
    }
    if (fanart && /^https?:\/\//i.test(fanart)) {
      return { url: fanart.replace(/^http:\/\//i, 'https://'), isWide: true, source: 'theaudiodb' };
    }
  } catch {
    // ignore 404/network errors from AudioDB
  }
  return null;
}

/**
 * Fetches an authentic high-resolution artist profile photo (never an album cover).
 * Priority: Deezer `picture_xl` -> Wikipedia `originalimage`/`thumbnail` -> TheAudioDB.
 */
export async function fetchRealArtistPhotoClient(
  artistName: string
): Promise<RealArtistPhotoResult | null> {
  const cleanName = cleanArtistQuery(artistName || '');
  if (!cleanName) return null;
  const cacheKey = normalizeArtistMatchKey(cleanName);
  const now = Date.now();
  const cached = realPhotoCache.get(cacheKey);
  if (cached) {
    const ttl = cached.result ? REAL_PHOTO_HIT_TTL : REAL_PHOTO_MISS_TTL;
    if (now - cached.ts < ttl) return cached.result;
  }

  // Run Deezer first (highest reliability & consistent 1000x1000 portraits), Wikipedia & AudioDB concurrently as fast backups
  const [deezerRes, wikiRes, audioDbRes] = await Promise.all([
    fetchDeezerArtistPhoto(cleanName).catch(() => null),
    fetchWikipediaArtistPhoto(cleanName).catch(() => null),
    fetchAudioDbArtistPhoto(cleanName).catch(() => null),
  ]);

  const best = deezerRes || wikiRes || audioDbRes || null;
  realPhotoCache.set(cacheKey, { ts: now, result: best });
  return best;
}

function cleanArtistQuery(raw: string): string {
  return raw
    .split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bx\b)\s*/i)[0]
    ?.trim() || raw.trim();
}

function normalizeId(rawId?: string | null): string {
  if (!rawId) return '';
  const trimmed = String(rawId).trim();
  const digits = trimmed.match(/^\d+$/)?.[0];
  if (digits) return digits;
  const prefixed = trimmed.match(/^(?:itunes|apple|artist):(\d+)$/i)?.[1];
  return prefixed || '';
}

interface ItunesResult {
  wrapperType?: string;
  collectionType?: string;
  kind?: string;
  artistId?: number;
  artistName?: string;
  primaryGenreName?: string;
  trackId?: number;
  trackName?: string;
  collectionId?: number;
  collectionName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  trackTimeMillis?: number;
  trackNumber?: number;
  trackCount?: number;
  releaseDate?: string;
  trackExplicitness?: string;
}

function mapItunesTrack(item: ItunesResult, fallbackArtist: string): TrackItem | null {
  const title = item.trackName?.trim();
  if (!title || !item.trackId) return null;
  const artist = item.artistName?.trim() || fallbackArtist;
  const album = item.collectionName?.trim() || title;
  const artwork = toHighResArtwork(item.artworkUrl100 || item.artworkUrl60);
  const duration = item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 0;
  return {
    id: `itunes:${item.trackId}`,
    title,
    artist,
    album,
    duration,
    artwork,
    source: 'resolve',
    fallbackQuery: `${artist} ${title}`.trim(),
    trackNumber: item.trackNumber,
    explicit: item.trackExplicitness === 'explicit',
  };
}

function mapItunesAlbum(item: ItunesResult, fallbackArtist: string): AlbumSummary | null {
  const title = item.collectionName?.trim();
  if (!title || !item.collectionId) return null;
  const year = item.releaseDate ? item.releaseDate.slice(0, 4) : undefined;
  const isSingle =
    /\b(single|ep)\b/i.test(title) ||
    (typeof item.trackCount === 'number' && item.trackCount > 0 && item.trackCount <= 5);
  return {
    id: `itunes-album:${item.collectionId}`,
    title,
    artist: item.artistName?.trim() || fallbackArtist,
    artwork: toHighResArtwork(item.artworkUrl100 || item.artworkUrl60),
    year,
    trackCount: item.trackCount,
    category: isSingle ? (title.toLowerCase().includes('ep') ? 'ep' : 'single') : 'album',
  };
}

async function fetchSaavnFallback(artistName: string): Promise<{ tracks: TrackItem[]; albums: AlbumSummary[] }> {
  try {
    const res = await fetch(
      `${SAAVN_API}/search/songs?query=${encodeURIComponent(artistName)}&limit=16`,
      { signal: AbortSignal.timeout(6500) }
    );
    if (!res.ok) return { tracks: [], albums: [] };
    const json = (await res.json()) as { data?: { results?: Array<Record<string, unknown>> } };
    const results = json?.data?.results || [];
    const tracks: TrackItem[] = [];
    for (const raw of results) {
      const id = String(raw.id || '').trim();
      const title = String(raw.name || raw.title || '').trim();
      if (!id || !title) continue;
      const imgs = Array.isArray(raw.image) ? raw.image : [];
      const bestImg = imgs[imgs.length - 1] as { link?: string; url?: string } | undefined;
      const artwork = toHighResArtwork(bestImg?.link || bestImg?.url || '');
      const dl = Array.isArray(raw.downloadUrl) ? raw.downloadUrl : [];
      const bestDl =
        (dl.find((d: { quality?: string }) => String(d?.quality || '').includes('320')) as
          | { link?: string; url?: string }
          | undefined) || (dl[dl.length - 1] as { link?: string; url?: string } | undefined);
      const primaryArtists =
        typeof raw.primaryArtists === 'string' && raw.primaryArtists.trim()
          ? raw.primaryArtists.trim()
          : artistName;
      const albumObj = raw.album as { name?: string } | string | undefined;
      const album = typeof albumObj === 'string' ? albumObj : String(albumObj?.name || title);
      tracks.push({
        id: `saavn:${id}`,
        title,
        artist: primaryArtists,
        album,
        duration: Number(raw.duration || 0) || 0,
        artwork,
        source: 'saavn',
        streamUrl: bestDl?.link || bestDl?.url || undefined,
        fallbackQuery: `${primaryArtists} ${title}`.trim(),
      });
    }
    return { tracks, albums: [] };
  } catch (err) {
    console.warn('[ArtistProfile] Saavn fallback failed:', artistName, err);
    return { tracks: [], albums: [] };
  }
}

/**
 * Pure client-side Artist Profile loader using CORS-free iTunes Search/Lookup API
 * (`https://itunes.apple.com`, `access-control-allow-origin: *`).
 * Works 100% in Browser, Electron (file:// / localhost), and Capacitor Android WebView.
 */
export async function fetchArtistProfileClient(
  artistName: string,
  artistId?: string | null,
  preferredArtwork?: string | null
): Promise<ArtistProfile> {
  const rawName = (artistName || '').trim();
  const cleanName = cleanArtistQuery(rawName);
  const numericId = normalizeId(artistId);

  console.info('[ArtistProfile] Fetching client-side profile:', {
    artistName: rawName,
    cleanName,
    artistId: numericId || artistId || null,
  });

  let resolvedId = numericId;
  let resolvedName = cleanName || rawName || 'Artist';
  let resolvedGenre = 'Music';
  let tracks: TrackItem[] = [];
  let albums: AlbumSummary[] = [];
  let singlesAndEps: AlbumSummary[] = [];

  // Start authentic artist photo lookup immediately in parallel with iTunes catalog calls
  const realPhotoPromise = cleanName ? fetchRealArtistPhotoClient(cleanName) : Promise.resolve(null);

  try {
    // 1. Resolve artistId via iTunes Search if not provided
    if (!resolvedId && cleanName) {
      const searchArtistRes = await fetch(
        `${ITUNES_SEARCH_URL}?term=${encodeURIComponent(cleanName)}&entity=musicArtist&limit=5`,
        { signal: AbortSignal.timeout(7000) }
      );
      if (searchArtistRes.ok) {
        const artistJson = (await searchArtistRes.json()) as { results?: ItunesResult[] };
        const hits = artistJson?.results || [];
        const lower = cleanName.toLowerCase();
        const exact =
          hits.find((h) => (h.artistName || '').trim().toLowerCase() === lower) ||
          hits.find((h) => (h.artistName || '').toLowerCase().includes(lower)) ||
          hits[0];
        if (exact?.artistId) {
          resolvedId = String(exact.artistId);
          resolvedName = exact.artistName?.trim() || resolvedName;
          resolvedGenre = exact.primaryGenreName?.trim() || resolvedGenre;
        }
      } else {
        console.warn('[ArtistProfile] iTunes artist search status:', searchArtistRes.status);
      }
    }

    // 2. Lookup top songs & albums by artistId (or search by name if no artistId found)
    if (resolvedId) {
      const [songsRes, albumsRes] = await Promise.all([
        fetch(
          `${ITUNES_LOOKUP_URL}?id=${encodeURIComponent(resolvedId)}&entity=song&limit=25`,
          { signal: AbortSignal.timeout(7500) }
        ).catch(() => null),
        fetch(
          `${ITUNES_LOOKUP_URL}?id=${encodeURIComponent(resolvedId)}&entity=album&limit=25`,
          { signal: AbortSignal.timeout(7500) }
        ).catch(() => null),
      ]);

      if (songsRes?.ok) {
        const songsJson = (await songsRes.json()) as { results?: ItunesResult[] };
        const list = songsJson?.results || [];
        const artistRow = list.find((r) => r.wrapperType === 'artist');
        if (artistRow?.artistName) resolvedName = artistRow.artistName.trim();
        if (artistRow?.primaryGenreName) resolvedGenre = artistRow.primaryGenreName.trim();
        tracks = list
          .filter((r) => r.wrapperType === 'track' || r.kind === 'song')
          .map((r) => mapItunesTrack(r, resolvedName))
          .filter((t): t is TrackItem => Boolean(t));
      }

      if (albumsRes?.ok) {
        const albumsJson = (await albumsRes.json()) as { results?: ItunesResult[] };
        const list = albumsJson?.results || [];
        const mapped = list
          .filter((r) => r.wrapperType === 'collection' || r.collectionType === 'Album')
          .map((r) => mapItunesAlbum(r, resolvedName))
          .filter((a): a is AlbumSummary => Boolean(a));
        albums = mapped.filter((a) => a.category === 'album');
        singlesAndEps = mapped.filter((a) => a.category !== 'album');
      }
    }

    // 3. Fallback search by artist name if lookup yielded empty songs
    if (tracks.length === 0 && cleanName) {
      const [songSearchRes, albumSearchRes] = await Promise.all([
        fetch(
          `${ITUNES_SEARCH_URL}?term=${encodeURIComponent(cleanName)}&entity=song&limit=25`,
          { signal: AbortSignal.timeout(7500) }
        ).catch(() => null),
        albums.length === 0
          ? fetch(
              `${ITUNES_SEARCH_URL}?term=${encodeURIComponent(cleanName)}&entity=album&limit=15`,
              { signal: AbortSignal.timeout(7500) }
            ).catch(() => null)
          : Promise.resolve(null),
      ]);

      if (songSearchRes?.ok) {
        const json = (await songSearchRes.json()) as { results?: ItunesResult[] };
        tracks = (json?.results || [])
          .map((r) => mapItunesTrack(r, resolvedName))
          .filter((t): t is TrackItem => Boolean(t));
        if (resolvedGenre === 'Music' && json?.results?.[0]?.primaryGenreName) {
          resolvedGenre = json.results[0].primaryGenreName;
        }
      }

      if (albumSearchRes?.ok) {
        const json = (await albumSearchRes.json()) as { results?: ItunesResult[] };
        const mapped = (json?.results || [])
          .map((r) => mapItunesAlbum(r, resolvedName))
          .filter((a): a is AlbumSummary => Boolean(a));
        albums = mapped.filter((a) => a.category === 'album');
        singlesAndEps = mapped.filter((a) => a.category !== 'album');
      }
    }
  } catch (err) {
    console.error('[ArtistProfile] iTunes client fetch error:', cleanName, err);
  }

  // 4. Last-resort Saavn fallback if iTunes returned no songs
  if (tracks.length === 0 && cleanName) {
    const saavn = await fetchSaavnFallback(cleanName);
    tracks = saavn.tracks;
    if (albums.length === 0) albums = saavn.albums;
  }

  const [realPhoto, bio] = await Promise.all([
    realPhotoPromise.catch(() => null),
    cleanName ? fetchArtistBioClient(resolvedName || cleanName) : Promise.resolve(''),
  ]);

  const fallbackPreferred =
    preferredArtwork && preferredArtwork.trim() ? preferredArtwork.trim() : '';
  const artwork =
    realPhoto?.url ||
    (isLikelyRealArtistPhotoUrl(fallbackPreferred) ? fallbackPreferred : '') ||
    fallbackPreferred ||
    albums[0]?.artwork ||
    singlesAndEps[0]?.artwork ||
    tracks[0]?.artwork ||
    '';

  const profile: ArtistProfile = {
    name: resolvedName,
    genre: resolvedGenre,
    artwork,
    heroBackdrop: realPhoto?.url || artwork,
    heroIsWide: realPhoto ? realPhoto.isWide : false,
    bio,
    albums,
    singlesAndEps,
    liveAlbums: [],
    compilations: [],
    appearsOn: [],
    tracks,
  };

  console.info('[ArtistProfile] Client profile loaded:', {
    name: profile.name,
    tracks: profile.tracks.length,
    albums: profile.albums.length,
    singlesAndEps: (profile.singlesAndEps || []).length,
    hasArtwork: Boolean(profile.artwork),
    photoSource: realPhoto?.source || 'fallback',
  });

  return profile;
}
