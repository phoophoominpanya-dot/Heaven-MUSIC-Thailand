import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookmarkCheck,
  Check,
  FolderInput,
  FolderPlus,
  GripVertical,
  Heart,
  ListMusic,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Shuffle,
  Sparkles,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n/useTranslation';
import type { TrackItem, UserPlaylist } from '../../types/music';
import { ArtworkImage } from '../ArtworkImage';
import { ImportPlaylistModal } from '../ImportPlaylistModal';
import { TrackRow } from '../TrackRow';

interface LibraryViewProps {
  playlists: UserPlaylist[];
  favorites: TrackItem[];
  libraryTracks: TrackItem[];
  offlineTracks: TrackItem[];
  recommendedSeedPool?: TrackItem[];
  currentTrackId?: string;
  isPlaying: boolean;
  isFavorite: (id: string) => boolean;
  isOffline: (id: string) => boolean;
  isSuggestedLess?: (track: TrackItem) => boolean;
  downloadingIds: Set<string>;
  onCreatePlaylist: (name: string, initialTrack?: TrackItem, description?: string) => UserPlaylist | null;
  onUpdatePlaylist: (
    id: string,
    patch: { name?: string; description?: string; isPinned?: boolean }
  ) => void;
  onImportPlaylist: (name: string, tracks: TrackItem[]) => UserPlaylist | null;
  onDeletePlaylist: (id: string) => void;
  onAddTrackToPlaylist: (playlistId: string, track: TrackItem) => boolean;
  onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  onReorderPlaylistTracks: (playlistId: string, fromIndex: number, toIndex: number) => void;
  onToggleLibraryTrack: (track: TrackItem) => void;
  onPlayTrack: (track: TrackItem, listContext?: TrackItem[]) => void;
  onAddToQueue: (track: TrackItem) => void;
  onToggleFavorite: (track: TrackItem) => void;
  onToggleOffline: (track: TrackItem) => void;
  onArtistClick: (artist: string) => void;
  onOpenTrackMenu?: (
    track: TrackItem,
    anchor?: { x: number; y: number },
    listContext?: TrackItem[]
  ) => void;
}

type LibrarySection = 'playlists' | 'saved' | 'favorites' | 'offline';

export const LibraryView: React.FC<LibraryViewProps> = ({
  playlists,
  favorites,
  libraryTracks,
  offlineTracks,
  recommendedSeedPool = [],
  currentTrackId,
  isPlaying,
  isFavorite,
  isOffline,
  isSuggestedLess,
  downloadingIds,
  onCreatePlaylist,
  onUpdatePlaylist,
  onImportPlaylist,
  onDeletePlaylist,
  onAddTrackToPlaylist,
  onRemoveTrackFromPlaylist,
  onReorderPlaylistTracks,
  onToggleLibraryTrack,
  onPlayTrack,
  onAddToQueue,
  onToggleFavorite,
  onToggleOffline,
  onArtistClick,
  onOpenTrackMenu,
}) => {
  const { t, lang } = useI18n();
  const [section, setSection] = useState<LibrarySection>('playlists');
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [newPlaylistDesc, setNewPlaylistDesc] = useState('');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(
    () => playlists[0]?.id || null
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isImportOpen, setIsImportOpen] = useState(false);

  // Edit active playlist metadata state
  const [isEditingMeta, setIsEditingMeta] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');

  // Drag & Drop state inside playlist
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  // Recommended songs inside active playlist
  const [recommendedTracks, setRecommendedTracks] = useState<TrackItem[]>([]);
  const [loadingRecs, setLoadingRecs] = useState(false);
  const [recsNonce, setRecsNonce] = useState(0);

  const activePlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedPlaylistId) || null,
    [playlists, selectedPlaylistId]
  );

  // Sync selectedPlaylistId when playlists load asynchronously (e.g. Cloud hydration) or active playlist is deleted
  useEffect(() => {
    if (!playlists.length) {
      if (selectedPlaylistId !== null) setSelectedPlaylistId(null);
      return;
    }
    if (!selectedPlaylistId || !playlists.some((p) => p.id === selectedPlaylistId)) {
      setSelectedPlaylistId(playlists[0].id);
    }
  }, [playlists, selectedPlaylistId]);

  // Reset edit state when switching playlists
  useEffect(() => {
    setIsEditingMeta(false);
    setConfirmDeleteId(null);
    if (activePlaylist) {
      setEditName(activePlaylist.name);
      setEditDesc(activePlaylist.description || '');
    }
  }, [activePlaylist?.id]);

  // Fetch Recommended Songs tailored for activePlaylist (excluding duplicates & Suggest Less tracks)
  const recsRequestIdRef = useRef(0);
  const loadRecommendations = useCallback(async () => {
    if (!activePlaylist) {
      setRecommendedTracks([]);
      return;
    }

    const requestId = ++recsRequestIdRef.current;
    const existingIds = new Set(activePlaylist.tracks.map((tr) => tr.id));
    const seedArtists = Array.from(
      new Set(
        activePlaylist.tracks
          .map((tr) => tr.artist?.trim())
          .filter((a): a is string => Boolean(a))
      )
    );

    const queries: string[] = [];
    if (seedArtists.length > 0) {
      const start = recsNonce % seedArtists.length;
      queries.push(seedArtists[start]);
      if (seedArtists.length > 1) {
        queries.push(seedArtists[(start + 1) % seedArtists.length]);
      }
    } else if (activePlaylist.name.trim()) {
      queries.push(activePlaylist.name.trim());
    }

    if (queries.length === 0) {
      queries.push(recsNonce % 2 === 0 ? 'Taylor Swift' : 'Three Man Down');
    }

    setLoadingRecs(true);
    try {
      const fetched: TrackItem[] = [];
      for (const q of queries.slice(0, 2)) {
        if (requestId !== recsRequestIdRef.current) return;
        try {
          const res = await fetch(`/api/search?q=${encodeURIComponent(q)}&type=tracks`);
          if (res.ok) {
            const data = await res.json();
            const list = Array.isArray(data.tracks)
              ? data.tracks
              : Array.isArray(data.items)
              ? data.items
              : [];
            fetched.push(...list);
          }
        } catch {
          // ignore network hiccup
        }
      }

      if (requestId !== recsRequestIdRef.current) return;

      const combined = [...fetched, ...recommendedSeedPool, ...favorites];
      const seen = new Set<string>();
      const filtered: TrackItem[] = [];

      for (const tr of combined) {
        if (!tr?.id || existingIds.has(tr.id) || seen.has(tr.id)) continue;
        if (isSuggestedLess?.(tr)) continue;
        seen.add(tr.id);
        filtered.push(tr);
      }

      // Rotate deterministically by recsNonce so Refresh yields fresh picks
      if (filtered.length > 8 && recsNonce > 0) {
        const shift = (recsNonce * 4) % filtered.length;
        const rotated = [...filtered.slice(shift), ...filtered.slice(0, shift)];
        setRecommendedTracks(rotated.slice(0, 8));
      } else {
        setRecommendedTracks(filtered.slice(0, 8));
      }
    } finally {
      if (requestId === recsRequestIdRef.current) {
        setLoadingRecs(false);
      }
    }
  }, [activePlaylist, recsNonce, recommendedSeedPool, favorites, isSuggestedLess]);

  useEffect(() => {
    if (section !== 'playlists' || !activePlaylist) return;
    void loadRecommendations();
    return () => {
      recsRequestIdRef.current += 1;
    };
  }, [section, activePlaylist?.id, recsNonce]);

  const filteredRecs = useMemo(() => {
    if (!activePlaylist) return [];
    const existingIds = new Set(activePlaylist.tracks.map((tr) => tr.id));
    return recommendedTracks.filter(
      (tr) => !existingIds.has(tr.id) && !(isSuggestedLess?.(tr) ?? false)
    );
  }, [recommendedTracks, activePlaylist, isSuggestedLess]);

  const handleSaveMeta = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlaylist) return;
    const cleanName = editName.trim();
    if (!cleanName) return;
    onUpdatePlaylist(activePlaylist.id, {
      name: cleanName,
      description: editDesc.trim(),
    });
    setIsEditingMeta(false);
  };

  const handleDropReorder = (toIndex: number) => {
    if (!activePlaylist || dragIdx === null || dragIdx === toIndex) {
      setDragIdx(null);
      setDragOverIdx(null);
      return;
    }
    onReorderPlaylistTracks(activePlaylist.id, dragIdx, toIndex);
    setDragIdx(null);
    setDragOverIdx(null);
  };

  const formatDisplayPlName = (pl: UserPlaylist) =>
    lang === 'en' && pl.id === 'pl-favorites-mix' && pl.name === 'เพลย์ลิสต์โปรดของฉัน'
      ? 'My Favorite Mix'
      : lang === 'th' && pl.id === 'pl-favorites-mix' && pl.name === 'My Favorite Mix'
      ? 'เพลย์ลิสต์โปรดของฉัน'
      : pl.name;

  return (
    <div className="space-y-6 pb-24 md:pb-16 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-white">
            {t('navLibrary')}
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-white/55">
            {lang === 'en'
              ? `${playlists.length} playlists · ${libraryTracks.length} saved · ${favorites.length} favorites · ${offlineTracks.length} offline`
              : `${playlists.length} เพลย์ลิสต์ · ${libraryTracks.length} ในคลัง · ${favorites.length} เพลงโปรด · ${offlineTracks.length} ออฟไลน์`}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsImportOpen(true)}
          className="tactile-btn inline-flex h-10 items-center gap-2 rounded-full bg-rose-500 px-4 text-xs font-semibold text-white hover:bg-rose-600 transition-colors shrink-0"
        >
          <FolderInput size={15} />
          <span>{lang === 'en' ? 'Import Playlist' : 'นำเข้าเพลย์ลิสต์'}</span>
        </button>
      </div>

      {/* Segmented Section Tabs */}
      <div className="no-scrollbar overflow-x-auto">
        <div className="inline-flex rounded-2xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-1 gap-1 shadow-sm dark:shadow-none">
          <button
            type="button"
            onClick={() => setSection('playlists')}
            className={`flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors whitespace-nowrap ${
              section === 'playlists'
                ? 'bg-rose-500 text-white'
                : 'text-zinc-600 dark:text-white/65 hover:text-zinc-900 dark:hover:text-white'
            }`}
          >
            <ListMusic size={14} />
            <span>{lang === 'en' ? 'Playlists' : 'เพลย์ลิสต์'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSection('saved')}
            className={`flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors whitespace-nowrap ${
              section === 'saved'
                ? 'bg-rose-500 text-white'
                : 'text-zinc-600 dark:text-white/65 hover:text-zinc-900 dark:hover:text-white'
            }`}
          >
            <BookmarkCheck size={14} />
            <span>{lang === 'en' ? 'Saved Songs' : 'เพลงในคลัง'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSection('favorites')}
            className={`flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors whitespace-nowrap ${
              section === 'favorites'
                ? 'bg-rose-500 text-white'
                : 'text-zinc-600 dark:text-white/65 hover:text-zinc-900 dark:hover:text-white'
            }`}
          >
            <Heart size={14} />
            <span>{lang === 'en' ? 'Favorites' : 'เพลงที่ถูกใจ'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSection('offline')}
            className={`flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors whitespace-nowrap ${
              section === 'offline'
                ? 'bg-rose-500 text-white'
                : 'text-zinc-600 dark:text-white/65 hover:text-zinc-900 dark:hover:text-white'
            }`}
          >
            <WifiOff size={14} />
            <span>{lang === 'en' ? 'Offline' : 'ฟัง Offline'}</span>
          </button>
        </div>
      </div>

      {/* Saved Songs Section (Add to Library) */}
      {section === 'saved' && (
        <div className="rounded-2xl bg-white dark:bg-[#121217] border border-zinc-200/80 dark:border-white/[0.08] p-2 shadow-sm dark:shadow-none">
          {libraryTracks.length > 0 ? (
            libraryTracks.map((track) => (
              <div key={track.id} className="flex items-center gap-1">
                <div className="min-w-0 flex-1">
                  <TrackRow
                    track={track}
                    isCurrent={currentTrackId === track.id}
                    isPlaying={isPlaying}
                    isFavorite={isFavorite(track.id)}
                    isOffline={isOffline(track.id)}
                    isDownloading={downloadingIds.has(track.id)}
                    onPlay={() => onPlayTrack(track, libraryTracks)}
                    onAddToQueue={() => onAddToQueue(track)}
                    onToggleFavorite={() => onToggleFavorite(track)}
                    onToggleOffline={() => onToggleOffline(track)}
                    onArtistClick={onArtistClick}
                    onOpenContextMenu={(anchor) => onOpenTrackMenu?.(track, anchor, libraryTracks)}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onToggleLibraryTrack(track)}
                  aria-label={lang === 'en' ? `Remove ${track.title} from library` : `ลบ ${track.title} ออกจากคลัง`}
                  title={lang === 'en' ? 'Remove from library' : 'นำออกจากคลังเพลง'}
                  className="mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-zinc-400 hover:bg-zinc-100 hover:text-rose-500 dark:text-white/40 dark:hover:bg-white/10 dark:hover:text-rose-400 transition-colors"
                >
                  <X size={16} />
                </button>
              </div>
            ))
          ) : (
            <div className="py-14 text-center text-sm text-zinc-500 dark:text-white/50">
              {lang === 'en'
                ? 'No saved songs yet. Long-press or right-click any song and choose "Add to Library".'
                : 'ยังไม่มีเพลงในคลัง กดค้างหรือคลิกขวาที่เพลงใดก็ได้แล้วเลือก "เพิ่มลงคลังเพลง"'}
            </div>
          )}
        </div>
      )}

      {/* Favorites Section */}
      {section === 'favorites' && (
        <div className="rounded-2xl bg-white dark:bg-[#121217] border border-zinc-200/80 dark:border-white/[0.08] p-2 shadow-sm dark:shadow-none">
          {favorites.length > 0 ? (
            favorites.map((track) => (
              <TrackRow
                key={track.id}
                track={track}
                isCurrent={currentTrackId === track.id}
                isPlaying={isPlaying}
                isFavorite={isFavorite(track.id)}
                isOffline={isOffline(track.id)}
                isDownloading={downloadingIds.has(track.id)}
                onPlay={() => onPlayTrack(track, favorites)}
                onAddToQueue={() => onAddToQueue(track)}
                onToggleFavorite={() => onToggleFavorite(track)}
                onToggleOffline={() => onToggleOffline(track)}
                onArtistClick={onArtistClick}
                onOpenContextMenu={(anchor) => onOpenTrackMenu?.(track, anchor, favorites)}
              />
            ))
          ) : (
            <div className="py-14 text-center text-sm text-zinc-500 dark:text-white/50">
              {lang === 'en'
                ? 'No favorite tracks yet. Tap the heart icon on any song to save it here.'
                : 'ยังไม่มีเพลงที่ถูกใจ แตะรูปหัวใจที่เพลงใดก็ได้เพื่อบันทึกไว้ที่นี่'}
            </div>
          )}
        </div>
      )}

      {/* Offline Saved Tracks Section */}
      {section === 'offline' && (
        <div className="rounded-2xl bg-white dark:bg-[#121217] border border-zinc-200/80 dark:border-white/[0.08] p-2 shadow-sm dark:shadow-none">
          {offlineTracks.length > 0 ? (
            offlineTracks.map((track) => (
              <TrackRow
                key={track.id}
                track={track}
                isCurrent={currentTrackId === track.id}
                isPlaying={isPlaying}
                isFavorite={isFavorite(track.id)}
                isOffline={isOffline(track.id)}
                isDownloading={downloadingIds.has(track.id)}
                onPlay={() => onPlayTrack(track, offlineTracks)}
                onAddToQueue={() => onAddToQueue(track)}
                onToggleFavorite={() => onToggleFavorite(track)}
                onToggleOffline={() => onToggleOffline(track)}
                onArtistClick={onArtistClick}
                onOpenContextMenu={(anchor) => onOpenTrackMenu?.(track, anchor, offlineTracks)}
              />
            ))
          ) : (
            <div className="py-14 text-center text-sm text-zinc-500 dark:text-white/50">
              {lang === 'en'
                ? 'No offline songs yet. Tap download on any song to listen without internet.'
                : 'ยังไม่มีเพลงที่บันทึกไว้ออฟไลน์ แตะไอคอนดาวน์โหลดบนเพลงที่ต้องการเพื่อเก็บไว้ฟังเมื่อไม่มีอินเทอร์เน็ต'}
            </div>
          )}
        </div>
      )}

      {/* Playlists Section */}
      {section === 'playlists' && (
        <div className="space-y-5">
          {/* Create Playlist Form (Title + Optional Description) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newPlaylistName.trim()) return;
              const created = onCreatePlaylist(newPlaylistName, undefined, newPlaylistDesc);
              setNewPlaylistName('');
              setNewPlaylistDesc('');
              if (created) setSelectedPlaylistId(created.id);
            }}
            className="rounded-2xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-3.5 shadow-sm dark:shadow-none space-y-2.5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="flex items-center gap-2.5 flex-1 min-w-0">
                <FolderPlus size={18} className="text-rose-500 dark:text-rose-400 shrink-0" />
                <input
                  type="text"
                  maxLength={120}
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  placeholder={lang === 'en' ? 'New playlist title...' : 'ตั้งชื่อเพลย์ลิสต์ใหม่...'}
                  className="h-10 min-w-0 flex-1 bg-transparent text-sm font-medium text-zinc-900 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-white/40 focus:outline-none"
                />
              </div>
              <input
                type="text"
                maxLength={300}
                value={newPlaylistDesc}
                onChange={(e) => setNewPlaylistDesc(e.target.value)}
                placeholder={lang === 'en' ? 'Description (optional)' : 'รายละเอียดเพลย์ลิสต์ (ไม่บังคับ)'}
                className="h-10 sm:w-64 rounded-xl bg-zinc-50 dark:bg-[#101015] border border-zinc-200/80 dark:border-white/[0.08] px-3 text-xs text-zinc-800 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-white/35 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!newPlaylistName.trim()}
                className="h-10 rounded-xl bg-rose-500 px-4 text-xs font-semibold text-white hover:bg-rose-600 transition-colors whitespace-nowrap disabled:opacity-45"
              >
                {lang === 'en' ? 'Create Playlist' : 'สร้างเพลย์ลิสต์'}
              </button>
            </div>
          </form>

          {/* Playlist Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {playlists.map((pl) => {
              const displayPlName = formatDisplayPlName(pl);
              const coverArt = pl.tracks.find((tr) => Boolean(tr.artwork))?.artwork || '';
              const isSelected = selectedPlaylistId === pl.id;
              const isConfirmingDelete = confirmDeleteId === pl.id;

              return (
                <div
                  key={pl.id}
                  className={`flex items-center justify-between gap-3 rounded-2xl bg-white dark:bg-[#141419] border p-3.5 transition-all shadow-sm dark:shadow-none ${
                    isSelected
                      ? 'border-rose-500/70 ring-1 ring-rose-500/25'
                      : 'border-zinc-200/80 dark:border-white/[0.08] hover:border-zinc-300 dark:hover:border-white/20'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedPlaylistId(pl.id === selectedPlaylistId ? null : pl.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-zinc-200 dark:bg-[#1d1d26]">
                      <ArtworkImage src={coverArt} alt={displayPlName} className="h-full w-full" iconSize={20} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-semibold text-zinc-900 dark:text-white">
                        {displayPlName}
                      </p>
                      {pl.description && (
                        <p className="truncate text-xs text-zinc-500 dark:text-white/50">{pl.description}</p>
                      )}
                      <p className="mt-0.5 text-[11px] text-zinc-400 dark:text-white/45 font-mono-tabular">
                        {pl.tracks.length} {t('tracksUnit')}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {pl.tracks.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onPlayTrack(pl.tracks[0], pl.tracks)}
                        aria-label={`${t('play')} ${displayPlName}`}
                        className="flex h-9 w-9 items-center justify-center rounded-xl bg-zinc-200/80 dark:bg-white/10 text-zinc-900 dark:text-white hover:bg-rose-500 hover:text-white transition-colors"
                      >
                        <Play size={15} className="fill-current" />
                      </button>
                    )}

                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onDeletePlaylist(pl.id);
                            setConfirmDeleteId(null);
                            if (selectedPlaylistId === pl.id) setSelectedPlaylistId(null);
                          }}
                          className="h-9 rounded-xl bg-rose-500 px-2.5 text-[11px] font-semibold text-white hover:bg-rose-600 transition-colors"
                        >
                          {lang === 'en' ? 'Delete' : 'ยืนยันลบ'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          aria-label="Cancel delete"
                          className="flex h-9 w-8 items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(pl.id)}
                        aria-label={`Delete ${displayPlName}`}
                        className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-400 dark:text-white/40 hover:bg-zinc-200/80 dark:hover:bg-white/10 hover:text-rose-500 dark:hover:text-rose-400 transition-colors"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Active Playlist Detail Editor, Reorderable Tracklist & Recommended Songs */}
          {activePlaylist && (
            <div className="space-y-5 rounded-3xl bg-white dark:bg-[#121217] border border-zinc-200/80 dark:border-white/[0.08] p-4 sm:p-6 shadow-sm dark:shadow-none">
              {/* Playlist Header & Metadata Editor */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-zinc-200/80 dark:border-white/[0.08]">
                <div className="flex items-start gap-4 min-w-0 flex-1">
                  <div className="h-20 w-20 sm:h-24 sm:w-24 shrink-0 overflow-hidden rounded-2xl bg-zinc-200 dark:bg-[#1d1d26] shadow-md">
                    <ArtworkImage
                      src={activePlaylist.tracks.find((tr) => Boolean(tr.artwork))?.artwork || ''}
                      alt={formatDisplayPlName(activePlaylist)}
                      className="h-full w-full"
                      iconSize={32}
                    />
                  </div>

                  {isEditingMeta ? (
                    <form onSubmit={handleSaveMeta} className="min-w-0 flex-1 space-y-2">
                      <input
                        type="text"
                        maxLength={120}
                        required
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder={lang === 'en' ? 'Playlist title' : 'ชื่อเพลย์ลิสต์'}
                        className="h-10 w-full rounded-xl bg-zinc-50 dark:bg-[#1a1a22] border border-zinc-200 dark:border-white/[0.12] px-3 text-sm font-semibold text-zinc-900 dark:text-white focus:outline-none focus:border-rose-500"
                      />
                      <textarea
                        rows={2}
                        maxLength={300}
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        placeholder={lang === 'en' ? 'Add a description...' : 'เพิ่มรายละเอียดเพลย์ลิสต์...'}
                        className="w-full rounded-xl bg-zinc-50 dark:bg-[#1a1a22] border border-zinc-200 dark:border-white/[0.12] p-2.5 text-xs text-zinc-800 dark:text-white focus:outline-none focus:border-rose-500 resize-none"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          className="inline-flex h-8 items-center gap-1 rounded-full bg-rose-500 px-3.5 text-xs font-semibold text-white hover:bg-rose-600"
                        >
                          <Check size={13} />
                          <span>{lang === 'en' ? 'Save' : 'บันทึก'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsEditingMeta(false);
                            setEditName(activePlaylist.name);
                            setEditDesc(activePlaylist.description || '');
                          }}
                          className="h-8 rounded-full px-3 text-xs font-semibold text-zinc-600 dark:text-white/65 hover:bg-zinc-100 dark:hover:bg-white/10"
                        >
                          {lang === 'en' ? 'Cancel' : 'ยกเลิก'}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h2 className="font-display text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white truncate">
                          {formatDisplayPlName(activePlaylist)}
                        </h2>
                        <button
                          type="button"
                          onClick={() => {
                            setEditName(activePlaylist.name);
                            setEditDesc(activePlaylist.description || '');
                            setIsEditingMeta(true);
                          }}
                          aria-label={lang === 'en' ? 'Edit playlist info' : 'แก้ไขชื่อและรายละเอียดเพลย์ลิสต์'}
                          title={lang === 'en' ? 'Edit playlist' : 'แก้ไขเพลย์ลิสต์'}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900 dark:text-white/50 dark:hover:bg-white/10 dark:hover:text-white transition-colors"
                        >
                          <Pencil size={14} />
                        </button>
                      </div>
                      <p className="mt-1 text-xs sm:text-sm text-zinc-600 dark:text-white/60 line-clamp-2">
                        {activePlaylist.description?.trim()
                          ? activePlaylist.description
                          : lang === 'en'
                          ? 'Drag songs or use arrows to reorder anytime. Changes sync automatically.'
                          : 'ลากหรือกดลูกศรเพื่อสลับลำดับเพลงได้ทันที ข้อมูลซิงก์ข้ามอุปกรณ์อัตโนมัติ'}
                      </p>
                      <p className="mt-1.5 text-xs font-mono-tabular text-zinc-400 dark:text-white/45">
                        {activePlaylist.tracks.length} {t('tracksUnit')}
                      </p>
                    </div>
                  )}
                </div>

                {activePlaylist.tracks.length > 0 && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onPlayTrack(activePlaylist.tracks[0], activePlaylist.tracks)}
                      className="tactile-btn inline-flex h-10 items-center gap-2 rounded-full bg-rose-500 px-5 text-xs font-semibold text-white hover:bg-rose-600 transition-colors"
                    >
                      <Play size={14} className="fill-current" />
                      <span>{t('playAll')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const shuffled = [...activePlaylist.tracks].sort(() => Math.random() - 0.5);
                        if (shuffled[0]) onPlayTrack(shuffled[0], shuffled);
                      }}
                      className="tactile-btn inline-flex h-10 items-center gap-1.5 rounded-full bg-zinc-100 dark:bg-white/10 px-4 text-xs font-semibold text-zinc-900 dark:text-white hover:bg-zinc-200 dark:hover:bg-white/16 transition-colors"
                    >
                      <Shuffle size={14} />
                      <span>{t('shuffle')}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Playlist Tracks List with Drag & Drop + Move Up/Down + Remove */}
              <div className="space-y-1">
                {activePlaylist.tracks.length > 0 ? (
                  activePlaylist.tracks.map((track, idx) => {
                    const isDragged = dragIdx === idx;
                    const isDragTarget = dragOverIdx === idx && dragIdx !== idx;
                    return (
                      <div
                        key={`${track.id}-${idx}`}
                        draggable
                        onDragStart={() => setDragIdx(idx)}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (dragOverIdx !== idx) setDragOverIdx(idx);
                        }}
                        onDragLeave={() => {
                          if (dragOverIdx === idx) setDragOverIdx(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          handleDropReorder(idx);
                        }}
                        onDragEnd={() => {
                          setDragIdx(null);
                          setDragOverIdx(null);
                        }}
                        className={`flex items-center gap-1 rounded-2xl transition-all ${
                          isDragged ? 'opacity-45 scale-[0.99]' : ''
                        } ${
                          isDragTarget
                            ? 'ring-2 ring-rose-500/70 bg-rose-500/5'
                            : ''
                        }`}
                      >
                        <div
                          className="hidden sm:flex h-10 w-6 shrink-0 cursor-grab active:cursor-grabbing items-center justify-center text-zinc-400 dark:text-white/30 hover:text-zinc-700 dark:hover:text-white/70"
                          title={lang === 'en' ? 'Drag to reorder' : 'ลากเพื่อสลับลำดับ'}
                          aria-hidden="true"
                        >
                          <GripVertical size={15} />
                        </div>

                        <div className="min-w-0 flex-1">
                          <TrackRow
                            track={track}
                            trackIndexNumber={idx + 1}
                            isCurrent={currentTrackId === track.id}
                            isPlaying={isPlaying}
                            isFavorite={isFavorite(track.id)}
                            isOffline={isOffline(track.id)}
                            isDownloading={downloadingIds.has(track.id)}
                            onPlay={() => onPlayTrack(track, activePlaylist.tracks)}
                            onAddToQueue={() => onAddToQueue(track)}
                            onToggleFavorite={() => onToggleFavorite(track)}
                            onToggleOffline={() => onToggleOffline(track)}
                            onArtistClick={onArtistClick}
                            onOpenContextMenu={(anchor) =>
                              onOpenTrackMenu?.(track, anchor, activePlaylist.tracks)
                            }
                          />
                        </div>

                        {/* Reorder Up / Down & Remove */}
                        <div className="flex items-center gap-0.5 shrink-0 pr-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => onReorderPlaylistTracks(activePlaylist.id, idx, idx - 1)}
                            aria-label={lang === 'en' ? 'Move song up' : 'เลื่อนเพลงขึ้น'}
                            title={lang === 'en' ? 'Move Up' : 'เลื่อนขึ้น'}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 dark:text-white/40 hover:bg-zinc-100 dark:hover:bg-white/10 hover:text-zinc-900 dark:hover:text-white disabled:opacity-25 disabled:pointer-events-none transition-colors"
                          >
                            <ArrowUp size={14} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === activePlaylist.tracks.length - 1}
                            onClick={() => onReorderPlaylistTracks(activePlaylist.id, idx, idx + 1)}
                            aria-label={lang === 'en' ? 'Move song down' : 'เลื่อนเพลงลง'}
                            title={lang === 'en' ? 'Move Down' : 'เลื่อนลง'}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 dark:text-white/40 hover:bg-zinc-100 dark:hover:bg-white/10 hover:text-zinc-900 dark:hover:text-white disabled:opacity-25 disabled:pointer-events-none transition-colors"
                          >
                            <ArrowDown size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveTrackFromPlaylist(activePlaylist.id, track.id)}
                            aria-label={
                              lang === 'en'
                                ? `Remove ${track.title} from playlist`
                                : `ลบ ${track.title} ออกจากเพลย์ลิสต์`
                            }
                            title={lang === 'en' ? 'Remove from playlist' : 'ลบออกจากเพลย์ลิสต์'}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 dark:text-white/40 hover:bg-rose-500/12 hover:text-rose-500 dark:hover:text-rose-400 transition-colors"
                          >
                            <X size={15} />
                          </button>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="py-10 text-center text-sm text-zinc-500 dark:text-white/50">
                    {lang === 'en'
                      ? 'This playlist is empty. Tap + on any Recommended Song below to add it right away!'
                      : 'เพลย์ลิสต์นี้ยังว่างอยู่ กดปุ่ม + ในหมวด "เพลงแนะนำ" ด้านล่างเพื่อเพิ่มเพลงได้ทันที'}
                  </div>
                )}
              </div>

              {/* Recommended Songs Inside Playlist (+ Immediate Add) */}
              <div className="pt-5 border-t border-zinc-200/80 dark:border-white/[0.08] space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-zinc-900 dark:text-white flex items-center gap-2">
                      <Sparkles size={16} className="text-rose-500" />
                      <span>{lang === 'en' ? 'Recommended Songs' : 'เพลงแนะนำสำหรับเพลย์ลิสต์นี้'}</span>
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-white/50 mt-0.5">
                      {lang === 'en'
                        ? 'Tap + to add directly to this playlist'
                        : 'แตะปุ่ม + เพื่อเพิ่มเพลงเข้าเพลย์ลิสต์นี้ได้ทันที'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setRecsNonce((n) => n + 1)}
                    disabled={loadingRecs}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-zinc-200 dark:border-white/[0.12] px-3.5 text-xs font-semibold text-zinc-700 dark:text-white/80 hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors disabled:opacity-50"
                  >
                    {loadingRecs ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <RefreshCw size={13} />
                    )}
                    <span>{lang === 'en' ? 'Refresh' : 'รีเฟรช'}</span>
                  </button>
                </div>

                {loadingRecs && filteredRecs.length === 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {[0, 1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="h-14 rounded-2xl bg-zinc-100 dark:bg-white/[0.05] animate-pulse"
                      />
                    ))}
                  </div>
                ) : filteredRecs.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {filteredRecs.map((rec) => (
                      <div
                        key={rec.id}
                        className="flex items-center gap-2 rounded-2xl bg-zinc-50/90 dark:bg-white/[0.03] border border-zinc-200/70 dark:border-white/[0.06] pr-2"
                      >
                        <div className="min-w-0 flex-1">
                          <TrackRow
                            track={rec}
                            isCurrent={currentTrackId === rec.id}
                            isPlaying={isPlaying}
                            isFavorite={isFavorite(rec.id)}
                            isOffline={isOffline(rec.id)}
                            isDownloading={downloadingIds.has(rec.id)}
                            onPlay={() => onPlayTrack(rec, filteredRecs)}
                            onAddToQueue={() => onAddToQueue(rec)}
                            onToggleFavorite={() => onToggleFavorite(rec)}
                            onToggleOffline={() => onToggleOffline(rec)}
                            onArtistClick={onArtistClick}
                            onOpenContextMenu={(anchor) =>
                              onOpenTrackMenu?.(rec, anchor, filteredRecs)
                            }
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => onAddTrackToPlaylist(activePlaylist.id, rec)}
                          aria-label={
                            lang === 'en'
                              ? `Add ${rec.title} to ${formatDisplayPlName(activePlaylist)}`
                              : `เพิ่ม ${rec.title} ลงใน ${formatDisplayPlName(activePlaylist)}`
                          }
                          title={lang === 'en' ? 'Add to playlist' : 'เพิ่มลงเพลย์ลิสต์'}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-500 text-white hover:bg-rose-600 active:scale-95 transition-all shadow-sm"
                        >
                          <Plus size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="py-4 text-xs text-zinc-500 dark:text-white/45 text-center">
                    {lang === 'en'
                      ? 'Tap Refresh to discover more tracks for this playlist.'
                      : 'กดรีเฟรชเพื่อค้นหาเพลงแนะนำเพิ่มเติมสำหรับเพลย์ลิสต์นี้'}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <ImportPlaylistModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onSavePlaylist={(name, tracks, playImmediately) => {
          const created = onImportPlaylist(name, tracks);
          setSection('playlists');
          if (created) {
            setSelectedPlaylistId(created.id);
            if (playImmediately && created.tracks.length > 0) {
              onPlayTrack(created.tracks[0], created.tracks);
            }
          }
        }}
      />
    </div>
  );
};
