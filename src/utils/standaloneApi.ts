import type { AlbumSummary, ArtistSummary, LyricsResponse, TrackItem } from '../types/music';
import { getApiBaseUrl } from './apiBase';
import { fetchArtistProfileClient } from './clientArtist';
import {
  fetchAlbumDetailClient,
  fetchHomeCatalogClient,
  fetchMusicVideoClient,
  searchCatalogClient,
} from './clientCatalog';
import { fetchClientWordLyrics } from './clientLyrics';
import { importPlaylistClient } from './clientPlaylistImport';
import {
  cleanAudioSearchTitle,
  scoreOfficialChannelPriority,
  shouldHardRejectCandidate,
  STREAM_FETCH_TIMEOUT_MS,
  STREAM_ROUND_FALLBACK_MS,
  stripTopicSuffix,
} from './audioFilter';

const SAAVN_API = 'https://jiosaavn-api-privatecvc2.vercel.app';
const AUDIUS_API = 'https://discoveryprovider.audius.co';
const PIPED_API_POOL = [
  'https://api.piped.private.coffee',
  'https://pipedapi.ducks.party',
];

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
      { signal: AbortSignal.timeout(STREAM_FETCH_TIMEOUT_MS) }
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
      { signal: AbortSignal.timeout(STREAM_FETCH_TIMEOUT_MS) }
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

interface PipedMusicSongHit {
  videoId: string;
  title: string;
  rawUploader: string;
  artist: string;
  duration: number;
}

async function searchPipedMusicSongs(
  query: string,
  originalTitle: string,
  targetArtist: string,
  limit = 8,
  fetcher: typeof fetch = fetch
): Promise<PipedMusicSongHit[]> {
  for (const base of PIPED_API_POOL) {
    try {
      const res = await fetcher(
        `${base}/search?q=${encodeURIComponent(query)}&filter=music_songs`,
        { signal: AbortSignal.timeout(STREAM_FETCH_TIMEOUT_MS) }
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        items?: Array<{ url?: string; title?: string; uploaderName?: string; duration?: number }>;
      };
      const items = json?.items || [];
      if (!items.length) continue;

      const parsed: PipedMusicSongHit[] = [];
      for (const item of items) {
        const match = item.url?.match(/v=([a-zA-Z0-9_-]{11})/);
        if (!match?.[1]) continue;
        const title = (item.title || '').trim();
        const rawUploader = (item.uploaderName || '').trim();
        const dur = Number(item.duration) || 0;
        if (!title || (dur > 0 && (dur < 40 || dur > 720))) continue;
        if (shouldHardRejectCandidate(title, originalTitle, rawUploader)) continue;
        parsed.push({
          videoId: match[1],
          title,
          rawUploader,
          artist: stripTopicSuffix(rawUploader) || 'Artist',
          duration: dur,
        });
      }

      if (parsed.length > 0) {
        const normTitle = cleanAudioSearchTitle(originalTitle).toLowerCase();
        const normArtist = targetArtist.toLowerCase().trim();
        const titleMatched = parsed.filter((x) => {
          if (!normTitle) return true;
          const nt = cleanAudioSearchTitle(x.title).toLowerCase();
          return nt === normTitle || (normTitle.length >= 3 && (nt.includes(normTitle) || normTitle.includes(nt)));
        });
        const ranked = titleMatched
          .map((x) => {
            let s = scoreOfficialChannelPriority(x.rawUploader, targetArtist);
            const nt = cleanAudioSearchTitle(x.title).toLowerCase();
            if (normTitle && nt === normTitle) s += 160;
            else if (normTitle && (nt.includes(normTitle) || normTitle.includes(nt))) s += 80;
            if (
              normArtist &&
              (x.artist.toLowerCase().includes(normArtist) ||
                normArtist.includes(x.artist.toLowerCase()) ||
                x.title.toLowerCase().includes(normArtist))
            ) {
              s += 120;
            }
            return { x, s };
          })
          .sort((a, b) => b.s - a.s)
          .map((e) => e.x);
        if (ranked.length > 0) return ranked.slice(0, limit);
      }
    } catch {
      // try next Piped instance
    }
  }
  return [];
}

function pickBestDirectMatch(candidates: TrackItem[], originalTitle: string, targetArtist: string): TrackItem | null {
  const normOrig = cleanAudioSearchTitle(originalTitle).toLowerCase();
  const normArt = targetArtist.toLowerCase().trim();
  const artTokens = normArt.split(/\s+/).filter((w) => w.length >= 2);
  const scored = candidates
    .filter((t) => Boolean(t.streamUrl) && !shouldHardRejectCandidate(t.title, originalTitle, t.artist))
    .map((t) => {
      const ia = t.artist.toLowerCase();
      const it = t.title.toLowerCase();
      const nt = cleanAudioSearchTitle(t.title).toLowerCase();
      let artistMatched = !normArt;
      if (normArt) {
        artistMatched =
          ia.includes(normArt) ||
          normArt.includes(ia) ||
          it.includes(normArt) ||
          scoreOfficialChannelPriority(t.artist, targetArtist) >= 70 ||
          (artTokens.length > 0 && artTokens.filter((tk) => ia.includes(tk) || it.includes(tk)).length / artTokens.length >= 0.7);
      }
      // Strictly reject tracks by a completely different artist
      if (!artistMatched) return { t, s: -1000 };

      let s = t.source === 'saavn' ? 40 : 15;
      s += scoreOfficialChannelPriority(t.artist, targetArtist);
      if (normOrig && nt === normOrig) s += 90;
      else if (normOrig && (nt.includes(normOrig) || normOrig.includes(nt))) s += 50;
      if (normArt && ia.includes(normArt)) s += 70;
      return { t, s };
    })
    .filter((x) => x.s >= (normArt ? 95 : 30))
    .sort((a, b) => b.s - a.s);
  return scored[0]?.t || null;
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
        signal: AbortSignal.timeout(STREAM_FETCH_TIMEOUT_MS),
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

  const rawTitle = (track.title || track.fallbackQuery || '').trim();
  const cleanTitle = cleanAudioSearchTitle(rawTitle);
  const artist = (track.artist || '').trim();
  const round1Query = [cleanTitle || rawTitle, artist].filter(Boolean).join(' ').trim();
  if (!round1Query) return null;

  // Round 1: `${cleanTitle} ${artist}` (strict filter, 4s threshold / 5s fetch timeout)
  const r1Start = Date.now();
  const [saavnHits, audiusHits] = await Promise.all([
    searchSaavnTracks(round1Query, 6, fetcher),
    searchAudiusTracks(round1Query, 4, fetcher),
  ]);
  const r1Best = pickBestDirectMatch([...saavnHits, ...audiusHits], rawTitle, artist);
  if (r1Best?.streamUrl) {
    const mimeType = r1Best.source === 'audius' ? 'audio/mpeg' : 'audio/mp4';
    streamUrlCache.set(track.id, {
      url: r1Best.streamUrl,
      mimeType,
      expiresAt: Date.now() + 20 * 60 * 1000,
    });
    return { url: r1Best.streamUrl, mimeType };
  }

  // Round 2: if not found or Round 1 exceeded 4s, retry with `${cleanTitle}` alone
  const r1Elapsed = Date.now() - r1Start;
  if (cleanTitle && (cleanTitle.toLowerCase() !== round1Query.toLowerCase() || r1Elapsed > STREAM_ROUND_FALLBACK_MS)) {
    const [saavnR2, audiusR2] = await Promise.all([
      searchSaavnTracks(cleanTitle, 6, fetcher),
      searchAudiusTracks(cleanTitle, 4, fetcher),
    ]);
    const r2Best = pickBestDirectMatch([...saavnR2, ...audiusR2], rawTitle, artist);
    if (r2Best?.streamUrl) {
      const mimeType = r2Best.source === 'audius' ? 'audio/mpeg' : 'audio/mp4';
      streamUrlCache.set(track.id, {
        url: r2Best.streamUrl,
        mimeType,
        expiresAt: Date.now() + 20 * 60 * 1000,
      });
      return { url: r2Best.streamUrl, mimeType };
    }
  }

  return null;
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
  init?: RequestInit,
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
    const type = (params.get('type') || 'all').trim();
    if (!q) return jsonResponse({ artists: [], albums: [], tracks: [] });

    const [itunesResults, saavnTracks] = await Promise.all([
      searchCatalogClient(q, type),
      searchSaavnTracks(q, 12, fetcher),
    ]);

    const seenTrack = new Set<string>();
    const tracks: TrackItem[] = [];
    for (const t of [...saavnTracks, ...itunesResults.tracks]) {
      const k = `${t.artist.toLowerCase()}::${t.title.toLowerCase()}`;
      if (seenTrack.has(k)) continue;
      seenTrack.add(k);
      tracks.push(t);
    }

    const artists =
      itunesResults.artists.length > 0 ? itunesResults.artists : deriveArtistsFromTracks(tracks);
    return jsonResponse({
      artists,
      albums: itunesResults.albums,
      tracks: tracks.slice(0, 25),
    });
  }

  if (pathname === '/api/home') {
    const lang = params.get('lang') === 'en' ? 'en' : 'th';
    const home = await fetchHomeCatalogClient(lang);
    return jsonResponse(home);
  }

  if (pathname === '/api/stream') {
    const id = (params.get('id') || '').trim();
    const q = (params.get('q') || '').trim();
    let parsedArtist = '';
    let parsedTitle = '';
    if (id.startsWith('resolve:')) {
      const payload = id.slice('resolve:'.length);
      if (payload.includes('|')) {
        const [aPart, tPart] = payload.split('|');
        parsedArtist = decodeURIComponent(aPart || '').trim();
        parsedTitle = decodeURIComponent(tPart || '').trim();
      } else {
        parsedTitle = decodeURIComponent(payload).trim();
      }
    }
    const baseTitle = parsedTitle || q;
    const track: TrackItem = {
      id,
      title: baseTitle,
      artist: parsedArtist,
      album: '',
      duration: 0,
      artwork: '',
      source: id.startsWith('audius:') ? 'audius' : 'saavn',
      fallbackQuery: q || [parsedArtist, parsedTitle].filter(Boolean).join(' ').trim(),
    };
    const resolved = await resolveStandaloneDirectAudioUrl(track, fetcher);
    if (resolved) {
      return jsonResponse({
        id,
        mimeType: resolved.mimeType,
        resolvedFrom: `standalone:${track.source}`,
        streamUrl: resolved.url,
        proxyUrl: resolved.url,
      });
    }

    // Fallback: Official Piped Music Songs (`filter=music_songs`) with strict remix/cover filter
    const cleanTitle = cleanAudioSearchTitle(baseTitle);
    const round1Q = [cleanTitle || baseTitle, parsedArtist].filter(Boolean).join(' ').trim();
    if (round1Q) {
      const r1Start = Date.now();
      let pipedHits = await searchPipedMusicSongs(round1Q, baseTitle, parsedArtist, 6, fetcher);
      if (!pipedHits.length && cleanTitle && (cleanTitle.toLowerCase() !== round1Q.toLowerCase() || Date.now() - r1Start > STREAM_ROUND_FALLBACK_MS)) {
        pipedHits = await searchPipedMusicSongs(cleanTitle, baseTitle, parsedArtist, 6, fetcher);
      }
      if (pipedHits.length > 0) {
        return jsonResponse({
          id,
          embedOnly: true,
          resolvedFrom: 'standalone:piped-music-songs',
          videoId: pipedHits[0].videoId,
          fallbackVideoIds: pipedHits.slice(1, 5).map((h) => h.videoId),
          duration: pipedHits[0].duration,
        });
      }
    }

    return jsonResponse({ error: 'Stream unavailable in standalone mode' }, 404);
  }

  if (pathname === '/api/lyrics') {
    const title = (params.get('title') || '').trim();
    const artist = (params.get('artist') || '').trim();
    const duration = Number(params.get('duration') || 0) || 0;
    if (!title) {
      return jsonResponse({ mode: 'none', source: 'none', lines: [] } satisfies LyricsResponse);
    }
    const result = await fetchClientWordLyrics(title, artist, duration, fetcher);
    if (result) {
      return jsonResponse(result satisfies LyricsResponse);
    }
    return jsonResponse({ mode: 'none', source: 'none', lines: [] } satisfies LyricsResponse);
  }

  if (pathname === '/api/artist') {
    const name = (params.get('name') || '').trim();
    const id = (params.get('id') || '').trim() || undefined;
    if (!name && !id) return jsonResponse({ error: 'Missing artist name or id' }, 400);
    const profile = await fetchArtistProfileClient(name, id);
    return jsonResponse(profile);
  }

  if (pathname === '/api/album') {
    const id = (params.get('id') || '').trim();
    const title = (params.get('title') || '').trim();
    const artist = (params.get('artist') || '').trim();
    const detail = await fetchAlbumDetailClient(id, title, artist);
    if (!detail) {
      return jsonResponse({ error: 'Album not found' }, 404);
    }
    return jsonResponse(detail);
  }

  if (pathname === '/api/mv-streams') {
    const title = (params.get('title') || '').trim();
    const artist = (params.get('artist') || '').trim();
    const mv = await fetchMusicVideoClient(title, artist);
    if (!mv) {
      return jsonResponse({ ok: false, streams: [], reason: 'No preview video found' });
    }
    return jsonResponse({
      ok: true,
      title: mv.title || title,
      duration: mv.duration,
      streams: [],
      fallbackPreviewUrl: mv.videoUrl,
    });
  }

  if (pathname === '/api/import-playlist') {
    let body: { url?: string; text?: string; name?: string; lang?: 'th' | 'en' } = {};
    try {
      if (typeof init?.body === 'string' && init.body.trim()) {
        body = JSON.parse(init.body) as typeof body;
      }
    } catch {
      return jsonResponse({ error: 'Invalid playlist import payload' }, 400);
    }
    const imported = await importPlaylistClient(body, fetcher);
    if (!imported || !imported.tracks.length) {
      return jsonResponse(
        { error: 'No tracks found from this link or text payload' },
        422
      );
    }
    return jsonResponse({
      name: imported.name,
      sourceLabel: imported.sourceLabel,
      totalParsed: imported.tracks.length,
      tracks: imported.tracks,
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
