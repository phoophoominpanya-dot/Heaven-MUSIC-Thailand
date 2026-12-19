import type { AppLanguage } from '../i18n/useTranslation';
import type {
  AlbumDetail,
  AlbumSummary,
  ArtistSummary,
  MoodPlaylist,
  TrackItem,
} from '../types/music';

const ITUNES_SEARCH_URL = 'https://itunes.apple.com/search';
const ITUNES_LOOKUP_URL = 'https://itunes.apple.com/lookup';
const WIKI_EN_SUMMARY = 'https://en.wikipedia.org/api/rest_v1/page/summary/';
const WIKI_TH_SUMMARY = 'https://th.wikipedia.org/api/rest_v1/page/summary/';
const SAAVN_API = 'https://jiosaavn-api-privatecvc2.vercel.app';

interface ItunesItem {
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
  previewUrl?: string;
}

function toHighResArtwork(url?: string): string {
  if (!url) return '';
  return url
    .trim()
    .replace(/^http:\/\//i, 'https://')
    .replace(/\/\d+x\d+bb(\.[a-z0-9]+)$/i, '/600x600bb$1')
    .replace(/\/\d+x\d+([-.])/i, '/600x600$1');
}

function extractNumericId(raw?: string): string {
  if (!raw) return '';
  const trimmed = String(raw).trim();
  return (
    trimmed.match(/^\d+$/)?.[0] ||
    trimmed.match(/(?:itunes-album|itunes|apple|album):(\d+)/i)?.[1] ||
    ''
  );
}

function mapTrack(item: ItunesItem, fallbackArtist = 'Artist'): TrackItem | null {
  const title = item.trackName?.trim();
  if (!title || !item.trackId) return null;
  const artist = item.artistName?.trim() || fallbackArtist;
  const album = item.collectionName?.trim() || title;
  return {
    id: `itunes:${item.trackId}`,
    title,
    artist,
    album,
    duration: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 0,
    artwork: toHighResArtwork(item.artworkUrl100 || item.artworkUrl60),
    source: 'resolve',
    fallbackQuery: `${artist} ${title}`.trim(),
    trackNumber: item.trackNumber,
    explicit: item.trackExplicitness === 'explicit',
  };
}

function mapAlbum(item: ItunesItem, fallbackArtist = 'Artist'): AlbumSummary | null {
  const title = item.collectionName?.trim();
  if (!title || !item.collectionId) return null;
  const isSingle =
    /\b(single|ep)\b/i.test(title) ||
    (typeof item.trackCount === 'number' && item.trackCount > 0 && item.trackCount <= 5);
  return {
    id: `itunes-album:${item.collectionId}`,
    title,
    artist: item.artistName?.trim() || fallbackArtist,
    artwork: toHighResArtwork(item.artworkUrl100 || item.artworkUrl60),
    year: item.releaseDate ? item.releaseDate.slice(0, 4) : undefined,
    trackCount: item.trackCount,
    category: isSingle ? (title.toLowerCase().includes('ep') ? 'ep' : 'single') : 'album',
  };
}

const bioCache = new Map<string, string>();

/**
 * Fetches an artist biography from Wikipedia REST API (CORS-free `access-control-allow-origin: *`).
 */
export async function fetchArtistBioClient(
  artistName: string,
  lang: AppLanguage = 'en'
): Promise<string> {
  const clean = (artistName || '').trim().split(/\s*(?:,|&|\bfeat\.?|\bft\.?)\s*/i)[0]?.trim();
  if (!clean) return '';
  const cacheKey = `${clean.toLowerCase()}::${lang}`;
  if (bioCache.has(cacheKey)) return bioCache.get(cacheKey) || '';

  const slug = encodeURIComponent(clean.replace(/\s+/g, '_'));
  const endpoints =
    lang === 'th'
      ? [`${WIKI_TH_SUMMARY}${slug}`, `${WIKI_EN_SUMMARY}${slug}`]
      : [`${WIKI_EN_SUMMARY}${slug}`, `${WIKI_TH_SUMMARY}${slug}`];

  for (const url of endpoints) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5500) });
      if (!res.ok) continue;
      const json = (await res.json()) as { extract?: string; type?: string };
      if (json?.type === 'disambiguation') continue;
      const text = (json?.extract || '').trim();
      if (text.length >= 25) {
        bioCache.set(cacheKey, text);
        return text;
      }
    } catch {
      // try next wiki endpoint
    }
  }

  bioCache.set(cacheKey, '');
  return '';
}

/**
 * Pure client-side Album Detail loader using iTunes Lookup API (`entity=song`).
 * Accepts either a numeric/prefixed collectionId or title+artist fallback search.
 */
export async function fetchAlbumDetailClient(
  albumId: string,
  hintTitle?: string,
  hintArtist?: string
): Promise<AlbumDetail | null> {
  let numericId = extractNumericId(albumId);
  let title = (hintTitle || '').trim();
  let artist = (hintArtist || '').trim();
  let artwork = '';
  let year: string | undefined;
  let genre: string | undefined;
  let category: AlbumDetail['category'] = 'album';
  let tracks: TrackItem[] = [];

  try {
    // 1. If albumId isn't an iTunes collectionId, search by album title + artist
    if (!numericId && (title || artist)) {
      const term = `${artist} ${title}`.trim();
      const sRes = await fetch(
        `${ITUNES_SEARCH_URL}?term=${encodeURIComponent(term)}&entity=album&limit=5`,
        { signal: AbortSignal.timeout(7000) }
      );
      if (sRes.ok) {
        const sJson = (await sRes.json()) as { results?: ItunesItem[] };
        const hits = sJson?.results || [];
        const tLower = title.toLowerCase();
        const match =
          hits.find((h) => tLower && (h.collectionName || '').toLowerCase() === tLower) ||
          hits.find((h) => tLower && (h.collectionName || '').toLowerCase().includes(tLower)) ||
          hits[0];
        if (match?.collectionId) {
          numericId = String(match.collectionId);
          title = match.collectionName?.trim() || title;
          artist = match.artistName?.trim() || artist;
          artwork = toHighResArtwork(match.artworkUrl100 || match.artworkUrl60);
          year = match.releaseDate ? match.releaseDate.slice(0, 4) : undefined;
          genre = match.primaryGenreName;
        }
      }
    }

    // 2. Lookup full tracklist via iTunes Lookup API
    if (numericId) {
      const res = await fetch(
        `${ITUNES_LOOKUP_URL}?id=${encodeURIComponent(numericId)}&entity=song&limit=100`,
        { signal: AbortSignal.timeout(7500) }
      );
      if (res.ok) {
        const json = (await res.json()) as { results?: ItunesItem[] };
        const rows = json?.results || [];
        const colRow = rows.find((r) => r.wrapperType === 'collection' || r.collectionType === 'Album');
        if (colRow) {
          title = colRow.collectionName?.trim() || title;
          artist = colRow.artistName?.trim() || artist;
          artwork = toHighResArtwork(colRow.artworkUrl100 || colRow.artworkUrl60) || artwork;
          year = colRow.releaseDate ? colRow.releaseDate.slice(0, 4) : year;
          genre = colRow.primaryGenreName || genre;
          const mapped = mapAlbum(colRow, artist);
          if (mapped?.category) category = mapped.category;
        }
        tracks = rows
          .filter((r) => r.wrapperType === 'track' || r.kind === 'song')
          .map((r) => mapTrack(r, artist))
          .filter((t): t is TrackItem => Boolean(t));
      }
    }

    // 3. Fallback search by album + artist songs if lookup returned empty tracks
    if (tracks.length === 0 && (title || artist)) {
      const term = `${artist} ${title}`.trim();
      const sRes = await fetch(
        `${ITUNES_SEARCH_URL}?term=${encodeURIComponent(term)}&entity=song&limit=25`,
        { signal: AbortSignal.timeout(7000) }
      );
      if (sRes.ok) {
        const json = (await sRes.json()) as { results?: ItunesItem[] };
        tracks = (json?.results || [])
          .map((r) => mapTrack(r, artist))
          .filter((t): t is TrackItem => Boolean(t));
        if (!artwork && tracks[0]?.artwork) artwork = tracks[0].artwork;
      }
    }

    // 4. Last-resort Saavn album lookup if albumId is a saavn-album id
    if (tracks.length === 0 && albumId.startsWith('saavn-album:')) {
      const cleanSaavnId = albumId.slice('saavn-album:'.length);
      const res = await fetch(`${SAAVN_API}/albums?id=${encodeURIComponent(cleanSaavnId)}`, {
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          data?: {
            name?: string;
            primaryArtists?: string;
            image?: Array<{ link?: string; url?: string }>;
            year?: string;
            songs?: Array<Record<string, unknown>>;
          };
        };
        const d = json?.data;
        if (d?.songs?.length) {
          title = d.name || title;
          artist = d.primaryArtists || artist;
          const img = d.image?.[d.image.length - 1];
          artwork = toHighResArtwork(img?.link || img?.url) || artwork;
          year = d.year ? String(d.year) : year;
          tracks = d.songs.map((s) => {
            const imgs = Array.isArray(s.image) ? (s.image as Array<{ link?: string; url?: string }>) : [];
            const dl = Array.isArray(s.downloadUrl)
              ? (s.downloadUrl as Array<{ quality?: string; link?: string; url?: string }>)
              : [];
            const bestDl = dl.find((x) => String(x.quality || '').includes('320')) || dl[dl.length - 1];
            const bestImg = imgs[imgs.length - 1];
            const tTitle = String(s.name || s.title || '').trim();
            const tArtist = String(s.primaryArtists || artist).trim();
            return {
              id: `saavn:${String(s.id || tTitle)}`,
              title: tTitle,
              artist: tArtist,
              album: title,
              duration: Number(s.duration || 0) || 0,
              artwork: toHighResArtwork(bestImg?.link || bestImg?.url) || artwork,
              source: 'saavn' as const,
              streamUrl: bestDl?.link || bestDl?.url || undefined,
              fallbackQuery: `${tArtist} ${tTitle}`.trim(),
            };
          });
        }
      }
    }
  } catch (err) {
    console.error('[AlbumDetail] Client album fetch failed:', { albumId, title, artist, err });
  }

  if (!tracks.length && !title) return null;

  return {
    id: albumId || (numericId ? `itunes-album:${numericId}` : `album:${title}`),
    title: title || 'Album',
    artist: artist || 'Artist',
    artwork: artwork || tracks[0]?.artwork || '',
    year,
    genre,
    category,
    tracks,
  };
}

/**
 * Pure client-side Search across Songs, Albums, and Artists using CORS-free iTunes Search API.
 */
export async function searchCatalogClient(
  query: string,
  _type: string = 'all'
): Promise<{ artists: ArtistSummary[]; albums: AlbumSummary[]; tracks: TrackItem[] }> {
  const clean = (query || '').trim();
  if (!clean) return { artists: [], albums: [], tracks: [] };

  const artists: ArtistSummary[] = [];
  const albums: AlbumSummary[] = [];
  const tracks: TrackItem[] = [];
  const seenArtist = new Set<string>();
  const seenAlbum = new Set<string>();

  try {
    const res = await fetch(
      `${ITUNES_SEARCH_URL}?term=${encodeURIComponent(clean)}&entity=song,album,musicArtist&limit=25`,
      { signal: AbortSignal.timeout(7000) }
    );
    if (res.ok) {
      const json = (await res.json()) as { results?: ItunesItem[] };
      const rows = json?.results || [];

      for (const row of rows) {
        if (row.wrapperType === 'artist' && row.artistName) {
          const key = row.artistName.trim().toLowerCase();
          if (!seenArtist.has(key)) {
            seenArtist.add(key);
            artists.push({
              id: row.artistId ? String(row.artistId) : undefined,
              name: row.artistName.trim(),
              genre: row.primaryGenreName || 'Music',
              artwork: '',
            });
          }
        } else if (row.wrapperType === 'collection' || row.collectionType === 'Album') {
          const mapped = mapAlbum(row);
          if (mapped && !seenAlbum.has(mapped.id)) {
            seenAlbum.add(mapped.id);
            albums.push(mapped);
          }
        } else if (row.wrapperType === 'track' || row.kind === 'song') {
          const mapped = mapTrack(row);
          if (mapped) tracks.push(mapped);
        }
      }

      // Fill artist avatars from matching songs/albums if artist entity lacks artwork URL
      const artworkByArtist = new Map<string, string>();
      for (const item of [...tracks, ...albums]) {
        const key = item.artist.split(',')[0].trim().toLowerCase();
        if (item.artwork && !artworkByArtist.has(key)) {
          artworkByArtist.set(key, item.artwork);
        }
      }

      // Ensure matching artists exist even if iTunes mixed-entity omitted wrapperType='artist'
      for (const t of tracks) {
        const name = t.artist.split(',')[0].trim();
        const key = name.toLowerCase();
        if (!name || seenArtist.has(key) || artists.length >= 8) continue;
        seenArtist.add(key);
        artists.push({ name, genre: 'Pop', artwork: t.artwork });
      }

      for (const a of artists) {
        if (!a.artwork) {
          a.artwork = artworkByArtist.get(a.name.trim().toLowerCase()) || '';
        }
      }
    }
  } catch (err) {
    console.warn('[Search] Client iTunes search failed:', clean, err);
  }

  return {
    artists: artists.slice(0, 12),
    albums: albums.slice(0, 16),
    tracks: tracks.slice(0, 25),
  };
}

/**
 * Fetches playable HTTPS MP4 music video preview URLs directly from iTunes Music Video API
 * (CORS-free, no YouTube embed blocking).
 */
export async function fetchMusicVideoClient(
  title: string,
  artist: string
): Promise<{ videoUrl: string; title?: string; duration?: number } | null> {
  const cleanTitle = (title || '')
    .replace(/\s*\((?:official\s*)?(?:music\s*)?video\)/gi, '')
    .trim();
  const term = `${artist} ${cleanTitle}`.trim();
  if (!term) return null;

  try {
    const res = await fetch(
      `${ITUNES_SEARCH_URL}?term=${encodeURIComponent(term)}&entity=musicVideo&limit=5`,
      { signal: AbortSignal.timeout(6500) }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { results?: ItunesItem[] };
    const hits = json?.results || [];
    const matched =
      hits.find((h) => h.previewUrl && /^https:\/\//i.test(h.previewUrl)) ||
      hits.find((h) => Boolean(h.previewUrl));
    if (matched?.previewUrl) {
      return {
        videoUrl: matched.previewUrl.replace(/^http:\/\//i, 'https://'),
        title: matched.trackName,
        duration: matched.trackTimeMillis ? Math.round(matched.trackTimeMillis / 1000) : undefined,
      };
    }
  } catch (err) {
    console.warn('[MusicVideo] Client iTunes MV fetch failed:', term, err);
  }
  return null;
}

const DEFAULT_HOME_STATIONS: Array<{
  id: string;
  titleTh: string;
  titleEn: string;
  subtitleTh: string;
  subtitleEn: string;
  accentFrom: string;
  accentTo: string;
  query: string;
}> = [
  {
    id: 'pop',
    titleTh: 'ป๊อปฮิตติดชาร์ต',
    titleEn: 'Top Pop Hits',
    subtitleTh: 'เพลงฮิตระดับโลกและเพลงติดหูประจำวัน',
    subtitleEn: 'Global chart-toppers and daily favorites',
    accentFrom: '#f43f5e',
    accentTo: '#fb7185',
    query: 'Sabrina Carpenter',
  },
  {
    id: 'latenight',
    titleTh: 'ชิลล์ดึกฟังสบาย',
    titleEn: 'Late Night Chill',
    subtitleTh: 'ซินธ์ป๊อปและเมโลดี้นุ่มๆ สำหรับค่ำคืนนี้',
    subtitleEn: 'Synth-pop and mellow sounds for late nights',
    accentFrom: '#6366f1',
    accentTo: '#a855f7',
    query: 'Billie Eilish',
  },
  {
    id: 'rnb',
    titleTh: 'R&B / Soul ยามค่ำ',
    titleEn: 'R&B / Soul Nights',
    subtitleTh: 'กรูฟนุ่มลึกและเสียงร้องละมุน',
    subtitleEn: 'Deep grooves and smooth vocals after dark',
    accentFrom: '#ec4899',
    accentTo: '#8b5cf6',
    query: 'SZA',
  },
  {
    id: 'kpop',
    titleTh: 'K-Pop Station',
    titleEn: 'K-Pop Station',
    subtitleTh: 'รวมเพลงฮิตเกาหลีฟังต่อเนื่อง',
    subtitleEn: 'Non-stop trending K-Pop anthems',
    accentFrom: '#14b8a6',
    accentTo: '#3b82f6',
    query: 'NewJeans',
  },
];

const POPULAR_ARTIST_SEEDS = [
  { name: 'Taylor Swift', genre: 'Pop', id: '159260351' },
  { name: 'Sabrina Carpenter', genre: 'Pop', id: '390647681' },
  { name: 'Billie Eilish', genre: 'Alternative', id: '1065981054' },
  { name: 'The Weeknd', genre: 'R&B/Soul', id: '479756766' },
  { name: 'Ariana Grande', genre: 'Pop', id: '412778295' },
  { name: 'SZA', genre: 'R&B/Soul', id: '605800394' },
  { name: 'Bruno Mars', genre: 'Pop', id: '278873078' },
  { name: 'NewJeans', genre: 'K-Pop', id: '1635469682' },
];

/**
 * Pure client-side Home feed builder supplying MoodPlaylists (for Station Made For You),
 * Featured Tracks, Calm Tracks, and Artists Directory with real iTunes data & artwork.
 */
export async function fetchHomeCatalogClient(lang: AppLanguage = 'th'): Promise<{
  playlists: MoodPlaylist[];
  artists: ArtistSummary[];
  featuredTracks: TrackItem[];
  calmTracks: TrackItem[];
}> {
  const stationResults = await Promise.all(
    DEFAULT_HOME_STATIONS.map(async (st): Promise<MoodPlaylist> => {
      const data = await searchCatalogClient(st.query, 'tracks');
      return {
        id: st.id,
        title: lang === 'en' ? st.titleEn : st.titleTh,
        subtitle: lang === 'en' ? st.subtitleEn : st.subtitleTh,
        accentFrom: st.accentFrom,
        accentTo: st.accentTo,
        query: st.query,
        tracks: data.tracks.slice(0, 12),
      };
    })
  );

  const featuredMap = new Map<string, TrackItem>();
  for (const pl of stationResults) {
    for (const tr of pl.tracks) {
      if (!featuredMap.has(tr.id)) featuredMap.set(tr.id, tr);
    }
  }
  const featuredTracks = Array.from(featuredMap.values()).slice(0, 24);
  const calmTracks = (stationResults.find((p) => p.id === 'latenight')?.tracks || featuredTracks).slice(0, 12);

  // Build Artists Directory with real artwork matched from fetched tracks
  const artworkByArtist = new Map<string, string>();
  for (const t of featuredTracks) {
    const key = t.artist.split(',')[0].trim().toLowerCase();
    if (t.artwork && !artworkByArtist.has(key)) artworkByArtist.set(key, t.artwork);
  }

  const artists: ArtistSummary[] = await Promise.all(
    POPULAR_ARTIST_SEEDS.map(async (seed) => {
      let art = artworkByArtist.get(seed.name.toLowerCase()) || '';
      if (!art && seed.id) {
        try {
          const res = await fetch(
            `${ITUNES_LOOKUP_URL}?id=${encodeURIComponent(seed.id)}&entity=album&limit=1`,
            { signal: AbortSignal.timeout(4500) }
          );
          if (res.ok) {
            const json = (await res.json()) as { results?: ItunesItem[] };
            const hit = (json?.results || []).find((r) => r.artworkUrl100 || r.artworkUrl60);
            art = toHighResArtwork(hit?.artworkUrl100 || hit?.artworkUrl60);
          }
        } catch {
          // keep empty; ArtworkImage falls back cleanly
        }
      }
      return {
        id: seed.id,
        name: seed.name,
        genre: seed.genre,
        artwork: art,
      };
    })
  );

  // Append any additional artists discovered in featuredTracks
  const seen = new Set(artists.map((a) => a.name.toLowerCase()));
  for (const tr of featuredTracks) {
    const primary = tr.artist.split(',')[0].trim();
    const key = primary.toLowerCase();
    if (!primary || seen.has(key) || artists.length >= 16) continue;
    seen.add(key);
    artists.push({ name: primary, genre: 'Pop', artwork: tr.artwork });
  }

  return {
    playlists: stationResults.filter((p) => p.tracks.length > 0),
    artists,
    featuredTracks,
    calmTracks,
  };
}
