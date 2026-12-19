import type { AlbumSummary, ArtistProfile, TrackItem } from '../types/music';
import { fetchArtistBioClient } from './clientCatalog';

const ITUNES_SEARCH_URL = 'https://itunes.apple.com/search';
const ITUNES_LOOKUP_URL = 'https://itunes.apple.com/lookup';
const SAAVN_API = 'https://jiosaavn-api-privatecvc2.vercel.app';

function toHighResArtwork(url?: string): string {
  if (!url) return '';
  const https = url.trim().replace(/^http:\/\//i, 'https://');
  return https
    .replace(/\/\d+x\d+bb(\.[a-z0-9]+)$/i, '/600x600bb$1')
    .replace(/\/\d+x\d+([-.])/i, '/600x600$1');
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

  const artwork =
    (preferredArtwork && preferredArtwork.trim()) ||
    albums[0]?.artwork ||
    singlesAndEps[0]?.artwork ||
    tracks[0]?.artwork ||
    '';

  const bio = cleanName ? await fetchArtistBioClient(resolvedName || cleanName) : '';

  const profile: ArtistProfile = {
    name: resolvedName,
    genre: resolvedGenre,
    artwork,
    heroBackdrop: artwork,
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
  });

  return profile;
}
