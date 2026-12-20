import type { TrackItem } from '../types/music';

export interface ImportedPlaylistResult {
  name: string;
  sourceLabel: string;
  tracks: TrackItem[];
}

export async function fetchViaPublicCorsProxy(
  targetUrl: string,
  fetcher: typeof fetch = fetch
): Promise<string | null> {
  const proxies = [
    `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`,
    `https://corsproxy.io/?url=${encodeURIComponent(targetUrl)}`,
    `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(targetUrl)}`,
  ];
  for (const proxyUrl of proxies) {
    try {
      const res = await fetcher(proxyUrl, { signal: AbortSignal.timeout(9000) });
      if (res.ok) {
        const text = await res.text();
        if (text && text.trim().length > 0) return text;
      }
    } catch {
      // try next public CORS proxy
    }
  }
  return null;
}

export function extractSpotifyResource(
  rawUrl: string
): { type: 'playlist' | 'album' | 'track'; id: string } | null {
  const trimmed = (rawUrl || '').trim();
  const uriMatch = trimmed.match(/^spotify:(playlist|album|track):([a-zA-Z0-9]+)$/i);
  if (uriMatch) {
    return {
      type: uriMatch[1].toLowerCase() as 'playlist' | 'album' | 'track',
      id: uriMatch[2],
    };
  }
  const urlMatch = trimmed.match(
    /open\.spotify\.com\/(?:intl-[a-z-]+\/)?(playlist|album|track)\/([a-zA-Z0-9]+)/i
  );
  if (urlMatch) {
    return {
      type: urlMatch[1].toLowerCase() as 'playlist' | 'album' | 'track',
      id: urlMatch[2],
    };
  }
  return null;
}

export function parseSpotifyEmbedHtml(html: string, fallbackName: string): ImportedPlaylistResult {
  const tracks: TrackItem[] = [];
  const seen = new Set<string>();
  let name = fallbackName;

  const pushTrack = (title: string, artist: string, duration = 0, artwork = '') => {
    const cleanTitle = title.replace(/\s+/g, ' ').trim();
    const cleanArtist = artist.replace(/\s+/g, ' ').trim() || 'Unknown Artist';
    if (!cleanTitle || cleanTitle.length < 2) return;
    const key = `${cleanTitle.toLowerCase()}::${cleanArtist.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    tracks.push({
      id: `imp:sp:${tracks.length}:${cleanTitle.slice(0, 16)}`,
      title: cleanTitle,
      artist: cleanArtist,
      album: name,
      artwork,
      duration,
      source: 'resolve',
      fallbackQuery: `${cleanTitle} ${cleanArtist}`.trim(),
      streamUrl: '',
    });
  };

  // Spotify Embed pages serialize the full entity JSON inside __NEXT_DATA__
  const nextDataMatch = html.match(
    /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i
  );
  if (nextDataMatch?.[1]) {
    try {
      const data = JSON.parse(nextDataMatch[1]) as {
        props?: {
          pageProps?: {
            state?: {
              data?: {
                entity?: {
                  name?: string;
                  title?: string;
                  coverArt?: { sources?: Array<{ url?: string }> };
                  trackList?: Array<{
                    title?: string;
                    subtitle?: string;
                    duration?: number;
                  }>;
                };
              };
            };
          };
        };
      };
      const entity = data?.props?.pageProps?.state?.data?.entity;
      if (entity?.name || entity?.title) {
        name = String(entity.name || entity.title).trim() || name;
      }
      const cover = entity?.coverArt?.sources?.[0]?.url || '';
      for (const item of entity?.trackList || []) {
        const durSec =
          typeof item.duration === 'number' && item.duration > 1000
            ? Math.round(item.duration / 1000)
            : Number(item.duration || 0) || 0;
        pushTrack(String(item.title || ''), String(item.subtitle || ''), durSec, cover);
      }
    } catch {
      // fall through to generic parser
    }
  }

  if (tracks.length > 0) {
    return { name, sourceLabel: 'Spotify', tracks };
  }
  return parseTracksFromClientPayload(html, fallbackName, 'Spotify');
}

export function parseTracksFromClientPayload(
  raw: string,
  fallbackName: string,
  sourceLabel: string
): ImportedPlaylistResult {
  const tracks: TrackItem[] = [];
  const seen = new Set<string>();
  const pushTrack = (title: string, artist: string, artwork = '', duration = 0) => {
    const cleanTitle = title.replace(/\s+/g, ' ').trim();
    const cleanArtist = artist.replace(/\s+/g, ' ').trim() || 'Unknown Artist';
    if (!cleanTitle || cleanTitle.length < 2) return;
    const key = `${cleanTitle.toLowerCase()}::${cleanArtist.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    tracks.push({
      id: `imp:${Date.now()}-${tracks.length}`,
      title: cleanTitle,
      artist: cleanArtist,
      album: fallbackName,
      artwork,
      duration,
      source: 'resolve',
      fallbackQuery: `${cleanTitle} ${cleanArtist}`.trim(),
      streamUrl: '',
    });
  };

  const trimmed = raw.trim();
  let detectedName = fallbackName;

  // 1) JSON array/object (supports generic playlists, iTunes lookup, Deezer API)
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      const list = Array.isArray(parsed)
        ? parsed
        : parsed.tracks?.data ||
          parsed.tracks?.items ||
          parsed.tracks ||
          parsed.items ||
          parsed.songs ||
          parsed.results ||
          [];
      if (typeof parsed.title === 'string' && parsed.title.trim()) detectedName = parsed.title.trim();
      if (typeof parsed.name === 'string' && parsed.name.trim()) detectedName = parsed.name.trim();
      for (const item of list) {
        const t = item?.track || item;
        if (!t || t.wrapperType === 'collection') continue;
        const title = String(t.title || t.name || t.trackName || '');
        const artist = Array.isArray(t.artists)
          ? t.artists.map((a: { name?: string }) => a?.name).filter(Boolean).join(', ')
          : typeof t.artist === 'object' && t.artist?.name
          ? String(t.artist.name)
          : String(t.artist || t.artistName || t.author || '');
        const art = String(
          t.artwork ||
            t.artworkUrl100 ||
            t.album?.cover_medium ||
            t.album?.cover ||
            t.album?.images?.[0]?.url ||
            ''
        );
        const dur =
          typeof t.duration === 'number'
            ? t.duration
            : typeof t.trackTimeMillis === 'number'
            ? Math.round(t.trackTimeMillis / 1000)
            : 0;
        pushTrack(title, artist, art, dur);
      }
    } catch {
      // fall through to text/HTML parsing
    }
  }

  // 2) HTML meta tags / Spotify / Apple Music / YouTube pages
  if (tracks.length === 0 && /<html|<meta|<title/i.test(trimmed)) {
    const titleMatch =
      trimmed.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
      trimmed.match(/<title[^>]*>([^<]+)<\/title>/i);
    if (titleMatch?.[1]) {
      detectedName =
        titleMatch[1].replace(/\s*[\|·-]\s*(Spotify|Apple Music|YouTube.*|Deezer).*$/i, '').trim() ||
        detectedName;
    }
    const ldMatches = trimmed.matchAll(
      /"@type"\s*:\s*"MusicRecording"[\s\S]{0,600}?"name"\s*:\s*"([^"]+)"/gi
    );
    for (const m of ldMatches) {
      pushTrack(m[1], detectedName);
    }
    if (tracks.length === 0 && titleMatch?.[1]) {
      const cleaned = titleMatch[1].replace(/\s*\|\s*Spotify.*$/i, '').trim();
      const parts = cleaned.split(/\s*[-–—]\s*/);
      if (parts.length >= 2) {
        pushTrack(parts[0], parts[1]);
      }
    }
    if (tracks.length === 0) {
      const ytMatches = trimmed.matchAll(
        /"title"\s*:\s*\{"runs"\s*:\s*\[\{"text"\s*:\s*"([^"]{3,90})"\}\]/g
      );
      let count = 0;
      for (const m of ytMatches) {
        if (count++ >= 50) break;
        const parts = m[1].split(/\s*[-–—]\s*/);
        if (parts.length >= 2) pushTrack(parts[1], parts[0]);
        else pushTrack(m[1], detectedName);
      }
    }
  }

  // 3) Plain text / M3U / CSV lines
  if (tracks.length === 0) {
    const lines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      if (line.startsWith('#EXTM3U') || line.startsWith('http://') || line.startsWith('https://')) {
        continue;
      }
      const cleaned = line.replace(/^#EXTINF:[^,]*,/, '').trim();
      const sep = cleaned.split(/\s+[-–—]\s+/);
      if (sep.length >= 2) {
        pushTrack(sep.slice(1).join(' - '), sep[0]);
      } else if (cleaned.includes(',')) {
        const cols = cleaned.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
        if (cols[0] && cols[0].toLowerCase() !== 'title' && cols[0].toLowerCase() !== 'track name') {
          pushTrack(cols[0], cols[1] || 'Unknown Artist');
        }
      } else {
        pushTrack(cleaned, 'Unknown Artist');
      }
      if (tracks.length >= 100) break;
    }
  }

  return {
    name: detectedName,
    sourceLabel,
    tracks,
  };
}

export async function importPlaylistClient(
  params: { url?: string; text?: string; name?: string; lang?: 'th' | 'en' },
  fetcher: typeof fetch = fetch
): Promise<ImportedPlaylistResult | null> {
  const defaultName =
    params.name?.trim() || (params.lang === 'en' ? 'Imported Playlist' : 'เพลย์ลิสต์นำเข้า');

  if (params.text?.trim()) {
    const parsed = parseTracksFromClientPayload(params.text, defaultName, 'Text / File');
    return parsed.tracks.length > 0 ? parsed : null;
  }

  const rawUrl = (params.url || '').trim();
  if (!rawUrl) return null;

  // 1) Spotify playlist / album / track via Spotify Embed SSR HTML (contains full __NEXT_DATA__ trackList)
  const sp = extractSpotifyResource(rawUrl);
  if (sp) {
    const embedUrl = `https://open.spotify.com/embed/${sp.type}/${sp.id}`;
    const embedHtml = await fetchViaPublicCorsProxy(embedUrl, fetcher);
    if (embedHtml) {
      const parsed = parseSpotifyEmbedHtml(embedHtml, defaultName);
      if (parsed.tracks.length > 0) return parsed;
    }
  }

  // 2) Apple Music album lookup directly via CORS-friendly iTunes Lookup API
  if (/music\.apple\.com/i.test(rawUrl)) {
    const appleAlbumId = rawUrl.match(/\/album\/[^/]+\/(\d{6,14})/i)?.[1] || rawUrl.match(/[?&]i=(\d{6,14})/)?.[1];
    if (appleAlbumId) {
      try {
        const lookupRes = await fetcher(
          `https://itunes.apple.com/lookup?id=${encodeURIComponent(appleAlbumId)}&entity=song`,
          { signal: AbortSignal.timeout(8000) }
        );
        if (lookupRes.ok) {
          const text = await lookupRes.text();
          const parsed = parseTracksFromClientPayload(text, defaultName, 'Apple Music');
          if (parsed.tracks.length > 0) return parsed;
        }
      } catch {
        // fall through to public CORS proxy
      }
    }
  }

  // 3) Deezer public API via CORS proxy
  const deezerMatch = rawUrl.match(/deezer\.com\/(?:[a-z]{2}\/)?(playlist|album)\/(\d+)/i);
  if (deezerMatch) {
    const dzText = await fetchViaPublicCorsProxy(
      `https://api.deezer.com/${deezerMatch[1].toLowerCase()}/${deezerMatch[2]}`,
      fetcher
    );
    if (dzText) {
      const parsed = parseTracksFromClientPayload(dzText, defaultName, 'Deezer');
      if (parsed.tracks.length > 0) return parsed;
    }
  }

  // 4) Generic URL via public CORS proxies (YouTube playlist HTML, Apple Music playlist, SoundCloud, M3U/CSV/JSON)
  const proxiedText = await fetchViaPublicCorsProxy(rawUrl, fetcher);
  if (!proxiedText) return null;

  let sourceLabel = 'Web Link';
  if (/spotify/i.test(rawUrl)) sourceLabel = 'Spotify';
  else if (/youtu/i.test(rawUrl)) sourceLabel = 'YouTube';
  else if (/apple/i.test(rawUrl)) sourceLabel = 'Apple Music';
  else if (/soundcloud/i.test(rawUrl)) sourceLabel = 'SoundCloud';
  else if (/deezer/i.test(rawUrl)) sourceLabel = 'Deezer';

  const parsed = parseTracksFromClientPayload(proxiedText, defaultName, sourceLabel);
  return parsed.tracks.length > 0 ? parsed : null;
}
