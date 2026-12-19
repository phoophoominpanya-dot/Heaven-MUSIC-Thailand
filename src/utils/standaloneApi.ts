import type { AlbumSummary, ArtistSummary, LyricLine, LyricsResponse, TrackItem } from '../types/music';
import { getApiBaseUrl } from './apiBase';

const SAAVN_API = 'https://jiosaavn-api-privatecvc2.vercel.app';
const AUDIUS_API = 'https://discoveryprovider.audius.co';
const LRCLIB_API = 'https://lrclib.net';

const streamUrlCache = new Map<string, { url: string; mimeType: string; expiresAt: number }>();

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function pickBestSaavnImage(images: unknown): string {
  if (!Array.isArray(images) || images.length === 0) return '';
  const last = images[images.length - 1] as { link?: string; url?: string } | undefined;
  return last?.link || last?.url || '';
}

function pickBestSaavnAudio(downloadUrls: unknown): string {
  if (!Array.isArray(downloadUrls) || downloadUrls.length === 0) return '';
  const ordered = [...downloadUrls] as Array<{ quality?: string; link?: string; url?: string }>;
  const preferred = ordered.find((d) => String(d.quality || '').includes('320')) ||
    ordered.find((d) => String(d.quality || '').includes('160')) ||
    ordered[ordered.length - 1];
  return preferred?.link || preferred?.url || '';
}

function mapSaavnSong(raw: Record<string, unknown>): TrackItem | null {
  const id = String(raw.id || '').trim();
  const title = decodeHtmlEntities(String(raw.name || raw.title || ''));
  if (!id || !title) return null;

  let artist = 'Unknown Artist';
  if (typeof raw.primaryArtists === 'string' && raw.primaryArtists.trim()) {
    artist = decodeHtmlEntities(raw.primaryArtists);
  } else if (raw.artists && typeof raw.artists === 'object') {
    const primary = (raw.artists as { primary?: Array<{ name?: string }> }).primary;
    if (Array.isArray(primary) && primary.length > 0) {
      artist = decodeHtmlEntities(primary.map((a) => a.name || '').filter(Boolean).join(', '));
    }
  }

  const albumObj = raw.album as { name?: string } | string | undefined;
  const album =
    typeof albumObj === 'string'
      ? decodeHtmlEntities(albumObj)
      : decodeHtmlEntities(String(albumObj?.name || title));

  const duration = Number(raw.duration || 0) || 0;
  const artwork = pickBestSaavnImage(raw.image);
  const streamUrl = pickBestSaavnAudio(raw.downloadUrl);

  if (streamUrl) {
    streamUrlCache.set(`saavn:${id}`, {
      url: streamUrl,
      mimeType: 'audio/mp4',
      expiresAt: Date.now() + 20 * 60 * 1000,
    });
  }

  return {
    id: `saavn:${id}`,
    title,
    artist,
    album,
    duration,
    artwork,
    source: 'saavn',
    streamUrl: streamUrl || undefined,
    fallbackQuery: `${artist} ${title}`.trim(),
    explicit: raw.explicitContent === 1 || raw.explicitContent === true,
  };
}

async function searchSaavnTracks(query: string, limit = 18, fetcher: typeof fetch = fetch): Promise<TrackItem[]> {
  try {
    const res = await fetcher(
      `${SAAVN_API}/search/songs?query=${encodeURIComponent(query)}&limit=${limit}`,
      { signal: AbortSignal.timeout(7000) }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: { results?: Array<Record<string, unknown>> } };
    const results = json?.data?.results || [];
    return results.map(mapSaavnSong).filter((t): t is TrackItem => Boolean(t));
  } catch {
    return [];
  }
}

async function searchSaavnAlbums(query: string, limit = 10, fetcher: typeof fetch = fetch): Promise<AlbumSummary[]> {
  try {
    const res = await fetcher(
      `${SAAVN_API}/search/albums?query=${encodeURIComponent(query)}&limit=${limit}`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: { results?: Array<Record<string, unknown>> } };
    const results = json?.data?.results || [];
    return results
      .map((a): AlbumSummary | null => {
        const id = String(a.id || '').trim();
        const title = decodeHtmlEntities(String(a.name || a.title || ''));
        if (!id || !title) return null;
        return {
          id: `saavn-album:${id}`,
          title,
          artist: decodeHtmlEntities(String(a.primaryArtists || 'Various Artists')),
          artwork: pickBestSaavnImage(a.image),
          year: a.year ? String(a.year) : undefined,
          trackCount: typeof a.songCount === 'number' ? a.songCount : undefined,
          category: 'album',
        };
      })
      .filter((a): a is AlbumSummary => Boolean(a));
  } catch {
    return [];
  }
}

async function searchAudiusTracks(query: string, limit = 10, fetcher: typeof fetch = fetch): Promise<TrackItem[]> {
  try {
    const res = await fetcher(
      `${AUDIUS_API}/v1/tracks/search?query=${encodeURIComponent(query)}&limit=${limit}&app_name=HeavenMusic`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: Array<Record<string, unknown>> };
    const items = json?.data || [];
    return items
      .map((raw): TrackItem | null => {
        const id = String(raw.id || '').trim();
        const title = String(raw.title || '').trim();
        if (!id || !title) return null;
        const user = raw.user as { name?: string } | undefined;
        const artist = String(user?.name || 'Audius Artist');
        const artworkObj = raw.artwork as Record<string, string> | undefined;
        const artwork = artworkObj?.['480x480'] || artworkObj?.['1000x1000'] || artworkObj?.['150x150'] || '';
        const streamUrl = `${AUDIUS_API}/v1/tracks/${encodeURIComponent(id)}/stream?app_name=HeavenMusic`;
        streamUrlCache.set(`audius:${id}`, {
          url: streamUrl,
          mimeType: 'audio/mpeg',
          expiresAt: Date.now() + 20 * 60 * 1000,
        });
        return {
          id: `audius:${id}`,
          title,
          artist,
          album: title,
          duration: Number(raw.duration || 0) || 0,
          artwork,
          source: 'audius',
          streamUrl,
          fallbackQuery: `${artist} ${title}`.trim(),
        };
      })
      .filter((t): t is TrackItem => Boolean(t));
  } catch {
    return [];
  }
}

export async function resolveStandaloneDirectAudioUrl(
  track: TrackItem,
  fetcher: typeof fetch = fetch
): Promise<{ url: string; mimeType: string } | null> {
  if (track.streamUrl && /^https:\/\//i.test(track.streamUrl)) {
    return {
      url: track.streamUrl,
      mimeType: track.source === 'audius' ? 'audio/mpeg' : 'audio/mp4',
    };
  }

  const cached = streamUrlCache.get(track.id);
  if (cached && cached.expiresAt > Date.now()) {
    return { url: cached.url, mimeType: cached.mimeType };
  }

  // If saavn track id is present, fetch exact song metadata directly first
  if (track.id.startsWith('saavn:')) {
    const saavnId = track.id.slice('saavn:'.length);
    try {
      const res = await fetcher(`${SAAVN_API}/songs?id=${encodeURIComponent(saavnId)}`, {
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const json = (await res.json()) as { data?: Array<Record<string, unknown>> };
        const song = json?.data?.[0];
        const url = song ? pickBestSaavnAudio(song.downloadUrl) : '';
        if (url) {
          streamUrlCache.set(track.id, {
            url,
            mimeType: 'audio/mp4',
            expiresAt: Date.now() + 20 * 60 * 1000,
          });
          return { url, mimeType: 'audio/mp4' };
        }
      }
    } catch {
      // fall through to query search
    }
  }

  const query = (track.fallbackQuery || `${track.artist} ${track.title}`).trim();
  if (!query) return null;

  const saavnHits = await searchSaavnTracks(query, 5, fetcher);
  const firstSaavn = saavnHits.find((t) => Boolean(t.streamUrl));
  if (firstSaavn?.streamUrl) {
    streamUrlCache.set(track.id, {
      url: firstSaavn.streamUrl,
      mimeType: 'audio/mp4',
      expiresAt: Date.now() + 20 * 60 * 1000,
    });
    return { url: firstSaavn.streamUrl, mimeType: 'audio/mp4' };
  }

  const audiusHits = await searchAudiusTracks(query, 3, fetcher);
  const firstAudius = audiusHits.find((t) => Boolean(t.streamUrl));
  if (firstAudius?.streamUrl) {
    streamUrlCache.set(track.id, {
      url: firstAudius.streamUrl,
      mimeType: 'audio/mpeg',
      expiresAt: Date.now() + 20 * 60 * 1000,
    });
    return { url: firstAudius.streamUrl, mimeType: 'audio/mpeg' };
  }

  return null;
}

function parseLrcToLines(lrc: string): LyricLine[] {
  const rawLines = lrc.split(/\r?\n/);
  const parsed: Array<{ start: number; text: string }> = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)/;

  for (const line of rawLines) {
    const m = line.match(regex);
    if (!m) continue;
    const min = Number(m[1]);
    const sec = Number(m[2]);
    const msStr = (m[3] || '0').padEnd(3, '0').slice(0, 3);
    const start = min * 60 + sec + Number(msStr) / 1000;
    const text = (m[4] || '').trim();
    if (text) parsed.push({ start, text });
  }

  return parsed.map((entry, idx) => {
    const end = idx + 1 < parsed.length ? Math.max(entry.start + 0.5, parsed[idx + 1].start) : entry.start + 4;
    return {
      start: entry.start,
      end,
      text: entry.text,
      words: [],
    };
  });
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function deriveArtistsFromTracks(tracks: TrackItem[]): ArtistSummary[] {
  const seen = new Set<string>();
  const out: ArtistSummary[] = [];
  for (const t of tracks) {
    const primary = t.artist.split(',')[0].trim();
    const key = primary.toLowerCase();
    if (!primary || primary === 'Unknown Artist' || seen.has(key)) continue;
    seen.add(key);
    out.push({ name: primary, genre: 'Pop', artwork: t.artwork });
    if (out.length >= 12) break;
  }
  return out;
}

/**
 * Handles relative /api/* requests directly against real, CORS-enabled upstream
 * APIs when running inside a packaged build (Windows EXE, Android APK, GitHub Pages)
 * without an Express server origin configured. Never returns mock data.
 */
export async function handleStandaloneApiRequest(
  apiPath: string,
  _init?: RequestInit,
  fetcher: typeof fetch = fetch
): Promise<Response> {
  const url = new URL(apiPath, 'https://heaven.local');
  const pathname = url.pathname;
  const params = url.searchParams;

  if (pathname === '/api/health') {
    return jsonResponse({
      ok: true,
      mode: 'standalone',
      timestamp: Date.now(),
      services: {
        server: 'standalone-upstream',
        lyricsProviders: 1,
        streamResolvers: 2,
      },
    });
  }

  if (pathname === '/api/search') {
    const q = (params.get('q') || '').trim();
    if (!q) return jsonResponse({ artists: [], albums: [], tracks: [] });

    const [saavnTracks, saavnAlbums, audiusTracks] = await Promise.all([
      searchSaavnTracks(q, 18, fetcher),
      searchSaavnAlbums(q, 8, fetcher),
      searchAudiusTracks(q, 6, fetcher),
    ]);

    const tracks = [...saavnTracks, ...audiusTracks].slice(0, 24);
    const artists = deriveArtistsFromTracks(tracks);
    return jsonResponse({ artists, albums: saavnAlbums, tracks });
  }

  if (pathname === '/api/home') {
    const lang = params.get('lang') === 'en' ? 'en' : 'th';
    const queries =
      lang === 'en'
        ? ['Sabrina Carpenter', 'The Weeknd', 'Taylor Swift']
        : ['Pop Hits', 'Sabrina Carpenter', 'Billie Eilish'];

    const results = await Promise.all(queries.map((q) => searchSaavnTracks(q, 8, fetcher)));
    const merged: TrackItem[] = [];
    const seen = new Set<string>();
    for (const list of results) {
      for (const t of list) {
        if (seen.has(t.id)) continue;
        seen.add(t.id);
        merged.push(t);
      }
    }
    const albums = await searchSaavnAlbums(lang === 'en' ? 'Top Hits' : 'Pop Hits', 10, fetcher);
    const artists = deriveArtistsFromTracks(merged);
    return jsonResponse({
      tracks: merged.slice(0, 24),
      trending: merged.slice(0, 12),
      recent: merged.slice(12, 24),
      artists,
      albums,
    });
  }

  if (pathname === '/api/stream') {
    const id = (params.get('id') || '').trim();
    const q = (params.get('q') || '').trim();
    const track: TrackItem = {
      id,
      title: q,
      artist: '',
      album: '',
      duration: 0,
      artwork: '',
      source: id.startsWith('audius:') ? 'audius' : 'saavn',
      fallbackQuery: q,
    };
    const resolved = await resolveStandaloneDirectAudioUrl(track, fetcher);
    if (!resolved) {
      return jsonResponse({ error: 'Stream unavailable in standalone mode' }, 404);
    }
    return jsonResponse({
      id,
      mimeType: resolved.mimeType,
      resolvedFrom: `standalone:${track.source}`,
      streamUrl: resolved.url,
      proxyUrl: resolved.url,
    });
  }

  if (pathname === '/api/lyrics') {
    const title = (params.get('title') || '').trim();
    const artist = (params.get('artist') || '').trim();
    if (!title) {
      return jsonResponse({ mode: 'none', source: 'none', lines: [] } satisfies LyricsResponse);
    }
    try {
      const q = artist ? `${title} ${artist}` : title;
      const res = await fetcher(`${LRCLIB_API}/api/search?q=${encodeURIComponent(q)}`, {
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) {
        return jsonResponse({ mode: 'none', source: 'lrclib', lines: [] } satisfies LyricsResponse);
      }
      const list = (await res.json()) as Array<{
        syncedLyrics?: string;
        plainLyrics?: string;
      }>;
      const withSynced = list.find((item) => item.syncedLyrics?.trim());
      if (withSynced?.syncedLyrics) {
        return jsonResponse({
          mode: 'line',
          source: 'lrclib',
          lines: parseLrcToLines(withSynced.syncedLyrics),
          plainText: withSynced.plainLyrics || undefined,
        } satisfies LyricsResponse);
      }
      const withPlain = list.find((item) => item.plainLyrics?.trim());
      if (withPlain?.plainLyrics) {
        return jsonResponse({
          mode: 'plain',
          source: 'lrclib',
          lines: [],
          plainText: withPlain.plainLyrics,
        } satisfies LyricsResponse);
      }
    } catch {
      // ignore lyrics lookup timeout
    }
    return jsonResponse({ mode: 'none', source: 'lrclib', lines: [] } satisfies LyricsResponse);
  }

  if (pathname === '/api/artist') {
    const name = (params.get('name') || '').trim();
    if (!name) return jsonResponse({ error: 'Missing artist name' }, 400);
    const [tracks, albums] = await Promise.all([
      searchSaavnTracks(name, 16, fetcher),
      searchSaavnAlbums(name, 10, fetcher),
    ]);
    return jsonResponse({
      name,
      genre: 'Music',
      artwork: tracks[0]?.artwork || albums[0]?.artwork || '',
      bio: '',
      topTracks: tracks,
      albums,
      singles: [],
    });
  }

  if (pathname === '/api/album') {
    const id = (params.get('id') || '').trim();
    const title = (params.get('title') || '').trim();
    const artist = (params.get('artist') || '').trim();
    const cleanId = id.startsWith('saavn-album:') ? id.slice('saavn-album:'.length) : id;
    if (cleanId) {
      try {
        const res = await fetcher(`${SAAVN_API}/albums?id=${encodeURIComponent(cleanId)}`, {
          signal: AbortSignal.timeout(6000),
        });
        if (res.ok) {
          const json = (await res.json()) as {
            data?: {
              name?: string;
              primaryArtists?: string;
              image?: unknown;
              year?: string;
              songs?: Array<Record<string, unknown>>;
            };
          };
          const d = json?.data;
          if (d?.songs?.length) {
            return jsonResponse({
              id,
              title: decodeHtmlEntities(String(d.name || title || 'Album')),
              artist: decodeHtmlEntities(String(d.primaryArtists || artist || 'Artist')),
              artwork: pickBestSaavnImage(d.image),
              year: d.year ? String(d.year) : undefined,
              tracks: d.songs.map(mapSaavnSong).filter((t): t is TrackItem => Boolean(t)),
            });
          }
        }
      } catch {
        // fall through to search
      }
    }
    const q = `${artist} ${title}`.trim() || title || artist;
    const tracks = q ? await searchSaavnTracks(q, 12, fetcher) : [];
    return jsonResponse({
      id,
      title: title || 'Album',
      artist: artist || 'Artist',
      artwork: tracks[0]?.artwork || '',
      tracks,
    });
  }

  if (pathname === '/api/auth/status') {
    return jsonResponse({ connected: false, backendRequired: true });
  }

  if (pathname === '/api/auth/logout') {
    return jsonResponse({ ok: true });
  }

  if (pathname === '/api/auth/url') {
    const base = getApiBaseUrl();
    return jsonResponse(
      {
        error: base
          ? 'Could not reach Discord OAuth endpoint on configured backend.'
          : 'Discord OAuth requires the Heaven Music Express backend server (set VITE_API_BASE_URL when building Windows/Android packages so OAuth client secrets stay on the server).',
      },
      503
    );
  }

  return jsonResponse(
    {
      error: `Endpoint ${pathname} requires a configured backend server (VITE_API_BASE_URL).`,
    },
    503
  );
}
