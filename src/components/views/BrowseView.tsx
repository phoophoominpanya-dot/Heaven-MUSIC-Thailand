import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, Disc3, History, Search, X } from 'lucide-react';
import { useI18n } from '../../i18n/useTranslation';
import { searchCatalogClient } from '../../utils/clientCatalog';
import type {
  AlbumSummary,
  ArtistSummary,
  SearchFilterType,
  SearchHistoryEntry,
  TrackItem,
} from '../../types/music';
import { AlbumDetailView } from '../AlbumDetailView';
import { ArtworkImage } from '../ArtworkImage';
import { TrackRow } from '../TrackRow';

interface BrowseViewProps {
  batterySaver?: boolean;
  currentTrackId?: string;
  isPlaying: boolean;
  isFavorite: (id: string) => boolean;
  isOffline: (id: string) => boolean;
  isSuggestedLess?: (track: TrackItem) => boolean;
  downloadingIds: Set<string>;
  searchHistory?: SearchHistoryEntry[];
  onRecordSearch?: (query: string) => void;
  onRemoveSearchItem?: (idOrQuery: string) => void;
  onClearSearchHistory?: () => void;
  onPlayTrack: (track: TrackItem, listContext?: TrackItem[]) => void;
  onAddToQueue: (track: TrackItem) => void;
  onToggleFavorite: (track: TrackItem) => void;
  onToggleOffline: (track: TrackItem) => void;
  onArtistClick: (artist: string, preferredArtwork?: string, artistId?: string) => void;
  onOpenTrackMenu?: (track: TrackItem, anchor?: { x: number; y: number }) => void;
}

const BROWSE_CATEGORIES = [
  { labelTh: 'T-Pop ฮิต', labelEn: 'T-Pop Hits', query: 'Three Man Down' },
  { labelTh: 'Taylor Swift', labelEn: 'Taylor Swift', query: 'Taylor Swift' },
  { labelTh: 'The Weeknd', labelEn: 'The Weeknd', query: 'The Weeknd' },
  { labelTh: 'อินดี้ & ชิลล์', labelEn: 'Indie & Chill', query: 'Polycat' },
  { labelTh: 'เคป๊อป', labelEn: 'K-Pop', query: 'NewJeans' },
  { labelTh: 'อิเล็กทรอนิกส์', labelEn: 'Electronic', query: 'electronic chill' },
];

const BrowseViewComponent: React.FC<BrowseViewProps> = ({
  batterySaver = false,
  currentTrackId,
  isPlaying,
  isFavorite,
  isOffline,
  isSuggestedLess,
  downloadingIds,
  searchHistory: syncedHistory,
  onRecordSearch,
  onRemoveSearchItem,
  onClearSearchHistory,
  onPlayTrack,
  onAddToQueue,
  onToggleFavorite,
  onToggleOffline,
  onArtistClick,
  onOpenTrackMenu,
}) => {
  const { t, lang } = useI18n();
  const [query, setQuery] = useState('');
  const [filterType, setFilterType] = useState<SearchFilterType>('all');
  const [artists, setArtists] = useState<ArtistSummary[]>([]);
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [tracks, setTracks] = useState<TrackItem[]>([]);
  const [selectedAlbum, setSelectedAlbum] = useState<AlbumSummary | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const savedScrollTopRef = useRef<number | null>(null);
  const debounceRef = useRef<number | null>(null);
  const activeSearchTokenRef = useRef(0);

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
      activeSearchTokenRef.current += 1;
    };
  }, []);

  const [localFallbackHistory, setLocalFallbackHistory] = useState<SearchHistoryEntry[]>([]);
  const historyList = syncedHistory ?? localFallbackHistory;

  const saveToHistory = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    if (onRecordSearch) {
      onRecordSearch(clean);
      return;
    }
    setLocalFallbackHistory((prev) => {
      const next = prev.filter((i) => i.query.toLowerCase() !== clean.toLowerCase());
      return [{ id: clean.toLowerCase(), query: clean, updatedAt: Date.now() }, ...next].slice(0, 20);
    });
  };

  const removeHistoryItem = (entry: SearchHistoryEntry) => {
    if (onRemoveSearchItem) {
      onRemoveSearchItem(entry.id || entry.query);
      return;
    }
    setLocalFallbackHistory((prev) => prev.filter((i) => i.id !== entry.id));
  };

  const clearHistory = () => {
    if (onClearSearchHistory) {
      onClearSearchHistory();
      return;
    }
    setLocalFallbackHistory([]);
  };

  const searchFilters: Array<{ id: SearchFilterType; label: string }> = [
    { id: 'all', label: lang === 'en' ? 'All' : 'ทั้งหมด' },
    { id: 'artists', label: t('navArtists') },
    { id: 'albums', label: lang === 'en' ? 'Albums' : 'อัลบั้ม' },
    { id: 'tracks', label: lang === 'en' ? 'Songs' : 'เพลง' },
  ];

  const runSearch = async (
    term: string,
    type: SearchFilterType = filterType,
    commitHistoryImmediately = false
  ) => {
    const clean = term.trim();
    if (!clean) {
      activeSearchTokenRef.current += 1;
      setArtists([]);
      setAlbums([]);
      setTracks([]);
      setHasSearched(false);
      return;
    }

    if (commitHistoryImmediately) {
      saveToHistory(clean);
    }

    const token = ++activeSearchTokenRef.current;
    setIsSearching(true);
    setHasSearched(true);
    try {
      let nextArtists: ArtistSummary[] = [];
      let nextAlbums: AlbumSummary[] = [];
      let nextTracks: TrackItem[] = [];

      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(clean)}&type=${type}`);
        if (res.ok) {
          const data = await res.json();
          nextArtists = Array.isArray(data.artists) ? data.artists : [];
          nextAlbums = Array.isArray(data.albums) ? data.albums : [];
          nextTracks = Array.isArray(data.tracks)
            ? data.tracks
            : Array.isArray(data.items)
            ? data.items
            : [];
        }
      } catch {
        // fall through to client iTunes search
      }

      if (nextArtists.length === 0 && nextAlbums.length === 0 && nextTracks.length === 0) {
        const clientRes = await searchCatalogClient(clean, type);
        nextArtists = clientRes.artists;
        nextAlbums = clientRes.albums;
        nextTracks = clientRes.tracks;
      }

      if (token !== activeSearchTokenRef.current) return;
      setArtists(nextArtists);
      setAlbums(nextAlbums);
      setTracks(nextTracks);
      if (!commitHistoryImmediately && clean.length >= 2) {
        saveToHistory(clean);
      }
    } catch {
      if (token !== activeSearchTokenRef.current) return;
      setArtists([]);
      setAlbums([]);
      setTracks([]);
    } finally {
      if (token === activeSearchTokenRef.current) {
        setIsSearching(false);
      }
    }
  };

  if (selectedAlbum) {
    return (
      <AlbumDetailView
        albumId={selectedAlbum.id}
        initialAlbum={selectedAlbum}
        batterySaver={batterySaver}
        backLabel={lang === 'en' ? 'Back to search' : 'กลับไปผลการค้นหา'}
        onBack={() => {
          setSelectedAlbum(null);
          const restoreTop = savedScrollTopRef.current;
          if (restoreTop !== null) {
            window.requestAnimationFrame(() => {
              const mainEl = document.querySelector('main');
              if (mainEl) mainEl.scrollTop = restoreTop;
            });
          }
        }}
        currentTrackId={currentTrackId}
        isPlaying={isPlaying}
        isFavorite={isFavorite}
        isOffline={isOffline}
        downloadingIds={downloadingIds}
        onPlayTrack={onPlayTrack}
        onAddToQueue={onAddToQueue}
        onToggleFavorite={onToggleFavorite}
        onToggleOffline={onToggleOffline}
        onArtistClick={(name) => {
          setSelectedAlbum(null);
          onArtistClick(name);
        }}
        onOpenTrackMenu={onOpenTrackMenu}
      />
    );
  }

  const hasAnyResults = artists.length > 0 || albums.length > 0 || tracks.length > 0;

  return (
    <div ref={rootRef} className="space-y-6 pb-24 md:pb-16 max-w-[1440px] mx-auto">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-white">
          {t('searchTitle')}
        </h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-white/55">{t('searchSub')}</p>
      </div>

      {/* Search Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (debounceRef.current) window.clearTimeout(debounceRef.current);
          runSearch(query, filterType, true);
        }}
        className="flex items-center gap-2 rounded-2xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.1] px-4 py-1.5 shadow-sm dark:shadow-none"
      >
        <Search size={18} className="shrink-0 text-rose-500 dark:text-rose-400" />
        <input
          type="search"
          aria-label={t('searchPlaceholder')}
          value={query}
          onChange={(e) => {
            const val = e.target.value;
            setQuery(val);
            if (debounceRef.current) window.clearTimeout(debounceRef.current);
            debounceRef.current = window.setTimeout(() => runSearch(val, filterType, false), 300);
          }}
          placeholder={t('searchPlaceholder')}
          className="h-11 min-w-0 flex-1 bg-transparent text-[15px] text-zinc-900 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-white/40 focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              if (debounceRef.current) window.clearTimeout(debounceRef.current);
              activeSearchTokenRef.current += 1;
              setQuery('');
              setArtists([]);
              setAlbums([]);
              setTracks([]);
              setHasSearched(false);
            }}
            aria-label="Clear search"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-400 dark:text-white/50 hover:text-zinc-900 dark:hover:text-white"
          >
            <X size={16} />
          </button>
        )}
        <button
          type="submit"
          aria-label={lang === 'en' ? 'Search' : 'ค้นหา'}
          className="inline-flex h-9 items-center justify-center rounded-xl bg-rose-500 px-3.5 text-xs font-semibold text-white hover:bg-rose-600 transition-colors shrink-0"
        >
          {lang === 'en' ? 'Search' : 'ค้นหา'}
        </button>
      </form>

      {/* Filter Tabs */}
      <div className="inline-flex flex-wrap rounded-full bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-1 gap-1 shadow-sm dark:shadow-none">
        {searchFilters.map((f) => {
          const active = filterType === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setFilterType(f.id);
                if (query.trim()) runSearch(query, f.id, false);
              }}
              className={`h-9 rounded-full px-4 text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-rose-500 text-white'
                  : 'text-zinc-600 dark:text-white/60 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {/* Search History Chips */}
      {!hasSearched && historyList.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-zinc-500 dark:text-white/55 flex items-center gap-1.5">
              <History size={14} />
              <span>{lang === 'en' ? 'Recent Searches' : 'ประวัติการค้นหาล่าสุด'}</span>
            </p>
            <button
              type="button"
              onClick={clearHistory}
              className="text-xs font-medium text-rose-500 hover:underline"
            >
              {lang === 'en' ? 'Clear All' : 'ล้างทั้งหมด'}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {historyList.map((item) => (
              <div
                key={item.id}
                className="group inline-flex items-center gap-1.5 h-9 rounded-full bg-white dark:bg-[#15151b] border border-zinc-200/80 dark:border-white/[0.08] pl-3.5 pr-2 text-xs font-semibold text-zinc-700 dark:text-white/80 shadow-sm dark:shadow-none"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (debounceRef.current) window.clearTimeout(debounceRef.current);
                    setQuery(item.query);
                    runSearch(item.query, filterType, true);
                  }}
                  className="hover:text-rose-500 transition-colors"
                >
                  {item.query}
                </button>
                <button
                  type="button"
                  onClick={() => removeHistoryItem(item)}
                  aria-label={lang === 'en' ? `Remove ${item.query} from history` : `ลบประวัติค้นหา ${item.query}`}
                  className="h-5 w-5 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors"
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Quick Category Suggestions when idle */}
      {!hasSearched && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-zinc-500 dark:text-white/55">
            {lang === 'en' ? 'Explore Categories' : 'หมวดหมู่แนะนำยอดนิยม'}
          </p>
          <div className="flex flex-wrap gap-2">
            {BROWSE_CATEGORIES.map((cat) => {
              const catLabel = lang === 'en' ? cat.labelEn : cat.labelTh;
              return (
                <button
                  key={cat.query}
                  type="button"
                  onClick={() => {
                    if (debounceRef.current) window.clearTimeout(debounceRef.current);
                    setQuery(cat.query);
                    runSearch(cat.query, filterType, true);
                  }}
                  className="h-10 rounded-full bg-white dark:bg-[#15151b] border border-zinc-200/80 dark:border-white/[0.08] px-4 text-xs font-semibold text-zinc-700 dark:text-white/80 hover:border-rose-500/50 hover:text-zinc-900 dark:hover:text-white transition-colors whitespace-nowrap shadow-sm dark:shadow-none"
                >
                  {catLabel}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Search Results */}
      {isSearching ? (
        <div className="space-y-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-16 rounded-2xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.06] animate-pulse"
            />
          ))}
        </div>
      ) : hasAnyResults ? (
        <div className={`space-y-7 ${!batterySaver ? 'animate-view-expand' : ''}`}>
          {/* Matching Artists */}
          {artists.length > 0 && (
            <section>
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white mb-3">
                {lang === 'en' ? 'Matching Artists' : 'ศิลปินที่ตรงกัน'}
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {artists.map((art) => (
                  <button
                    key={art.id || art.name}
                    type="button"
                    onClick={() => onArtistClick(art.name, art.artwork, art.id)}
                    className="group flex items-center gap-3 rounded-2xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-2.5 text-left hover:border-zinc-300 dark:hover:border-white/25 transition-colors shadow-sm dark:shadow-none"
                  >
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full bg-zinc-200 dark:bg-[#1c1c24] border border-zinc-200 dark:border-white/10">
                      <ArtworkImage src={art.artwork} alt={art.name} className="h-full w-full" iconSize={20} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white group-hover:text-rose-500 dark:group-hover:text-rose-400 transition-colors">
                        {art.name}
                      </p>
                      <p className="truncate text-xs text-zinc-500 dark:text-white/50">{art.genre}</p>
                    </div>
                    <ChevronRight size={15} className="shrink-0 text-zinc-400 dark:text-white/30 group-hover:text-zinc-700 dark:group-hover:text-white/70" />
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Matching Albums */}
          {albums.length > 0 && (
            <section>
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white mb-3">
                {lang === 'en' ? 'Albums' : 'อัลบั้ม'}
              </h2>
              <div className="no-scrollbar flex gap-3.5 overflow-x-auto pb-2">
                {albums.map((alb) => (
                  <button
                    key={alb.id}
                    type="button"
                    onClick={() => {
                      const mainEl = rootRef.current?.closest('main');
                      savedScrollTopRef.current = mainEl ? mainEl.scrollTop : 0;
                      setSelectedAlbum(alb);
                    }}
                    className="group w-36 shrink-0 text-left focus:outline-none"
                  >
                    <div className="relative aspect-square w-36 overflow-hidden rounded-2xl bg-zinc-200 dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] group-hover:border-zinc-400 dark:group-hover:border-white/25 transition-colors shadow-sm dark:shadow-none">
                      <ArtworkImage src={alb.artwork} alt={alb.title} className="h-full w-full" iconSize={28} />
                      <div className="absolute bottom-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/75 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                        <Disc3 size={15} />
                      </div>
                    </div>
                    <p className="mt-2 truncate text-xs font-semibold text-zinc-900 dark:text-white group-hover:text-rose-500 dark:group-hover:text-rose-400 transition-colors">
                      {alb.title}
                    </p>
                    <p className="truncate text-[11px] text-zinc-500 dark:text-white/50">
                      {alb.artist} {alb.year ? `· ${alb.year}` : ''}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Matching Tracks */}
          {tracks.length > 0 && (
            <section>
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white mb-3">
                {lang === 'en' ? 'Songs' : 'เพลง'}
              </h2>
              <div className="rounded-2xl bg-white dark:bg-[#121217] border border-zinc-200/80 dark:border-white/[0.08] p-2 divide-y divide-zinc-100 dark:divide-white/[0.04] shadow-sm dark:shadow-none">
                {[...tracks]
                  .sort((a, b) => Number(Boolean(isSuggestedLess?.(a))) - Number(Boolean(isSuggestedLess?.(b))))
                  .map((track) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    isCurrent={currentTrackId === track.id}
                    isPlaying={isPlaying}
                    isFavorite={isFavorite(track.id)}
                    isOffline={isOffline(track.id)}
                    isDownloading={downloadingIds.has(track.id)}
                    onPlay={() => onPlayTrack(track, tracks)}
                    onAddToQueue={() => onAddToQueue(track)}
                    onToggleFavorite={() => onToggleFavorite(track)}
                    onToggleOffline={() => onToggleOffline(track)}
                    onArtistClick={onArtistClick}
                    onOpenContextMenu={
                      onOpenTrackMenu ? (anchor) => onOpenTrackMenu(track, anchor) : undefined
                    }
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      ) : hasSearched ? (
        <div className="rounded-2xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] py-14 text-center text-sm text-zinc-600 dark:text-white/55">
          {lang === 'en' ? `No results found for "${query}"` : `ไม่พบผลลัพธ์สำหรับ "${query}"`}
        </div>
      ) : (
        <div className="rounded-2xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] py-14 text-center text-sm text-zinc-500 dark:text-white/50">
          {lang === 'en'
            ? 'Tap a quick tag above or type any artist, album, or track name'
            : 'แตะหมวดหมู่ด้านบนหรือพิมพ์ชื่อศิลปิน อัลบั้ม หรือเพลงที่ต้องการ'}
        </div>
      )}
    </div>
  );
};

export const BrowseView = React.memo(BrowseViewComponent);
