import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  ChevronRight,
  Copy,
  Heart,
  ListPlus,
  ListStart,
  Loader2,
  Plus,
  Quote,
  Radio,
  Share2,
  ThumbsDown,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/useTranslation';
import type { LyricsResponse, TrackItem, UserPlaylist } from '../types/music';
import { ArtworkImage } from './ArtworkImage';

export interface TrackContextMenuProps {
  track: TrackItem | null;
  anchor: { x: number; y: number } | null;
  playlists: UserPlaylist[];
  isFavorite: boolean;
  isInLibrary: boolean;
  isSuggestedLess: boolean;
  onClose: () => void;
  onPlayNext: (track: TrackItem) => void;
  onAddToPlaylist: (playlistId: string, track: TrackItem) => void;
  onCreatePlaylistWithTrack: (name: string, track: TrackItem) => void;
  onToggleLibrary: (track: TrackItem) => void;
  onShareSong: (track: TrackItem) => void;
  onShareLyrics: (track: TrackItem) => void;
  onCreateStation: (track: TrackItem) => void;
  onToggleFavorite: (track: TrackItem) => void;
  onToggleSuggestLess: (track: TrackItem) => void;
}

export const TrackContextMenu: React.FC<TrackContextMenuProps> = ({
  track,
  anchor,
  playlists,
  isFavorite,
  isInLibrary,
  isSuggestedLess,
  onClose,
  onPlayNext,
  onAddToPlaylist,
  onCreatePlaylistWithTrack,
  onToggleLibrary,
  onShareSong,
  onShareLyrics,
  onCreateStation,
  onToggleFavorite,
  onToggleSuggestLess,
}) => {
  const { lang } = useI18n();
  const [subView, setSubView] = useState<'actions' | 'playlists'>('actions');
  const [newPlName, setNewPlName] = useState('');
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );

  useEffect(() => {
    setSubView('actions');
    setNewPlName('');
  }, [track?.id, anchor]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!track) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [track, onClose]);

  const floatingStyle = useMemo<React.CSSProperties>(() => {
    if (isMobile || !anchor || typeof window === 'undefined') return {};
    const menuWidth = 288;
    const estimatedHeight = subView === 'playlists' ? 380 : 450;
    const pad = 12;
    const left = Math.min(Math.max(pad, anchor.x), Math.max(pad, window.innerWidth - menuWidth - pad));
    const top = Math.min(
      Math.max(pad, anchor.y),
      Math.max(pad, window.innerHeight - estimatedHeight - pad)
    );
    return {
      position: 'fixed',
      left: `${left}px`,
      top: `${top}px`,
      width: `${menuWidth}px`,
    };
  }, [isMobile, anchor, subView]);

  if (!track || typeof document === 'undefined') return null;

  const useSheet = isMobile || !anchor;

  const handleCreatePlaylist = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newPlName.trim();
    if (!clean) return;
    onCreatePlaylistWithTrack(clean, track);
    setNewPlName('');
    onClose();
  };

  const content = (
    <div
      onClick={(e) => e.stopPropagation()}
      style={useSheet ? undefined : floatingStyle}
      className={
        useSheet
          ? 'animate-popover-in w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white/98 dark:bg-[#16161f]/98 backdrop-blur-2xl border-t sm:border border-zinc-200 dark:border-white/14 shadow-2xl overflow-hidden pb-[max(env(safe-area-inset-bottom,0px),14px)]'
          : 'animate-popover-in rounded-2xl bg-white/98 dark:bg-[#16161f]/98 backdrop-blur-2xl border border-zinc-200 dark:border-white/14 shadow-2xl overflow-hidden max-h-[82dvh] flex flex-col'
      }
    >
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-zinc-200/80 dark:border-white/[0.08]">
        {subView === 'playlists' ? (
          <button
            type="button"
            onClick={() => setSubView('actions')}
            aria-label={lang === 'en' ? 'Back' : 'ย้อนกลับ'}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-100 dark:bg-white/10 text-zinc-800 dark:text-white hover:bg-zinc-200 dark:hover:bg-white/20"
          >
            <ArrowLeft size={16} />
          </button>
        ) : (
          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-zinc-200 dark:bg-[#22222c]">
            <ArtworkImage src={track.artwork} alt={track.title} className="h-full w-full" iconSize={18} />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white">
            {subView === 'playlists'
              ? lang === 'en'
                ? 'Add to Playlist'
                : 'เพิ่มลงเพลย์ลิสต์'
              : track.title}
          </p>
          <p className="truncate text-xs text-zinc-500 dark:text-white/55">
            {subView === 'playlists' ? track.title : track.artist}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={lang === 'en' ? 'Close menu' : 'ปิดเมนู'}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
        >
          <X size={16} />
        </button>
      </div>

      {subView === 'actions' ? (
        <div className="p-1.5 space-y-0.5 overflow-y-auto">
          <button
            type="button"
            onClick={() => {
              onPlayNext(track);
              onClose();
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-zinc-900 dark:text-white hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
          >
            <ListStart size={17} className="text-rose-500 shrink-0" />
            <span className="flex-1">{lang === 'en' ? 'Play Next' : 'เล่นเป็นเพลงถัดไป (Play Next)'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSubView('playlists')}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-zinc-900 dark:text-white hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
          >
            <ListPlus size={17} className="text-zinc-600 dark:text-white/75 shrink-0" />
            <span className="flex-1">{lang === 'en' ? 'Add to Playlist' : 'เพิ่มลงเพลย์ลิสต์'}</span>
            <ChevronRight size={15} className="text-zinc-400" />
          </button>

          <button
            type="button"
            onClick={() => {
              onToggleLibrary(track);
              onClose();
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-zinc-900 dark:text-white hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
          >
            {isInLibrary ? (
              <BookmarkCheck size={17} className="text-emerald-500 shrink-0" />
            ) : (
              <BookmarkPlus size={17} className="text-zinc-600 dark:text-white/75 shrink-0" />
            )}
            <span className="flex-1">
              {isInLibrary
                ? lang === 'en'
                  ? 'Remove from Library'
                  : 'นำออกจากคลังเพลง'
                : lang === 'en'
                ? 'Add to Library'
                : 'เพิ่มลงคลังเพลง'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onToggleFavorite(track);
              onClose();
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-zinc-900 dark:text-white hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
          >
            <Heart
              size={17}
              className={
                isFavorite ? 'fill-rose-500 text-rose-500 shrink-0' : 'text-zinc-600 dark:text-white/75 shrink-0'
              }
            />
            <span className="flex-1">
              {isFavorite
                ? lang === 'en'
                  ? 'Remove Favorite'
                  : 'นำออกจากรายการโปรด'
                : lang === 'en'
                ? 'Favorite'
                : 'รายการโปรด (Favorite)'}
            </span>
          </button>

          <div className="my-1 border-t border-zinc-200/70 dark:border-white/[0.07]" />

          <button
            type="button"
            onClick={() => {
              onCreateStation(track);
              onClose();
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-zinc-900 dark:text-white hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
          >
            <Radio size={17} className="text-rose-500 shrink-0" />
            <span className="flex-1">{lang === 'en' ? 'Create Station' : 'สร้างสถานีเพลงที่คล้ายกัน'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onShareSong(track);
              onClose();
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-zinc-900 dark:text-white hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
          >
            <Share2 size={17} className="text-zinc-600 dark:text-white/75 shrink-0" />
            <span className="flex-1">{lang === 'en' ? 'Share Song' : 'แชร์เพลง (Share Song)'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onShareLyrics(track);
              onClose();
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-zinc-900 dark:text-white hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
          >
            <Quote size={17} className="text-zinc-600 dark:text-white/75 shrink-0" />
            <span className="flex-1">{lang === 'en' ? 'Share Lyrics' : 'แชร์เนื้อเพลง (Share Lyrics)'}</span>
          </button>

          <div className="my-1 border-t border-zinc-200/70 dark:border-white/[0.07]" />

          <button
            type="button"
            onClick={() => {
              onToggleSuggestLess(track);
              onClose();
            }}
            className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors ${
              isSuggestedLess
                ? 'text-amber-600 dark:text-amber-300 bg-amber-500/10'
                : 'text-zinc-700 dark:text-white/80 hover:bg-zinc-100 dark:hover:bg-white/10'
            }`}
          >
            <ThumbsDown size={17} className="shrink-0" />
            <span className="flex-1">
              {isSuggestedLess
                ? lang === 'en'
                  ? 'Undo Suggest Less'
                  : 'เลิกซ่อน (แนะนำเพลงแนวนี้อีกครั้ง)'
                : lang === 'en'
                ? 'Suggest Less'
                : 'แนะนำให้น้อยลง (Suggest Less)'}
            </span>
          </button>
        </div>
      ) : (
        <div className="p-3 space-y-3 overflow-y-auto max-h-[60dvh]">
          <form onSubmit={handleCreatePlaylist} className="flex items-center gap-2">
            <input
              type="text"
              value={newPlName}
              onChange={(e) => setNewPlName(e.target.value)}
              placeholder={lang === 'en' ? 'New playlist name...' : 'สร้างเพลย์ลิสต์ใหม่...'}
              className="h-10 min-w-0 flex-1 rounded-xl bg-zinc-100 dark:bg-white/[0.06] border border-zinc-200 dark:border-white/[0.1] px-3 text-xs text-zinc-900 dark:text-white focus:outline-none focus:border-rose-400"
            />
            <button
              type="submit"
              disabled={!newPlName.trim()}
              aria-label={lang === 'en' ? 'Create and add' : 'สร้างและเพิ่มเพลง'}
              className="inline-flex h-10 items-center gap-1 rounded-xl bg-rose-500 px-3 text-xs font-semibold text-white hover:bg-rose-600 disabled:opacity-40"
            >
              <Plus size={14} />
              <span>{lang === 'en' ? 'Create' : 'สร้าง'}</span>
            </button>
          </form>

          <div className="space-y-1 max-h-60 overflow-y-auto">
            {playlists.length === 0 ? (
              <p className="py-4 text-center text-xs text-zinc-500 dark:text-white/50">
                {lang === 'en' ? 'No playlists yet' : 'ยังไม่มีเพลย์ลิสต์'}
              </p>
            ) : (
              playlists.map((pl) => {
                const already = pl.tracks.some((t) => t.id === track.id);
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      if (!already) {
                        onAddToPlaylist(pl.id, track);
                      }
                      onClose();
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-zinc-900 dark:text-white hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs sm:text-sm font-semibold">{pl.name}</p>
                      <p className="text-[11px] text-zinc-500 dark:text-white/50 font-mono-tabular">
                        {pl.tracks.length} {lang === 'en' ? 'songs' : 'เพลง'}
                      </p>
                    </div>
                    {already ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-500">
                        <Check size={14} />
                        {lang === 'en' ? 'Added' : 'เพิ่มแล้ว'}
                      </span>
                    ) : (
                      <Plus size={16} className="text-rose-500 shrink-0" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'en' ? 'Track actions' : 'เมนูจัดการเพลง'}
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={`fixed inset-0 z-[95] bg-black/55 backdrop-blur-[2px] ${
        useSheet ? 'flex items-end sm:items-center justify-center sm:p-4' : ''
      }`}
    >
      {content}
    </div>,
    document.body
  );
};

interface ShareLyricsModalProps {
  track: TrackItem | null;
  onClose: () => void;
  onNotify: (message: string) => void;
}

export const ShareLyricsModal: React.FC<ShareLyricsModalProps> = ({ track, onClose, onNotify }) => {
  const { lang } = useI18n();
  const [loading, setLoading] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);

  useEffect(() => {
    if (!track) return;
    let cancelled = false;
    setLoading(true);
    setLines([]);
    setSelectedIndices([]);

    (async () => {
      try {
        const params = new URLSearchParams({
          title: track.title,
          artist: track.artist,
          album: track.album || '',
          duration: String(track.duration || 0),
        });
        const res = await fetch(`/api/lyrics?${params.toString()}`);
        if (!res.ok) throw new Error('Lyrics unavailable');
        const data: LyricsResponse = await res.json();
        const extracted =
          data.lines && data.lines.length > 0
            ? data.lines
                .filter((l) => !l.isInstrumental && !l.isBackingOnly && l.text.trim())
                .map((l) => l.text.trim())
            : (data.plainText || '')
                .split(/\r?\n/)
                .map((l) => l.trim())
                .filter(Boolean);

        if (!cancelled) {
          setLines(extracted);
          if (extracted.length > 0) {
            const start = Math.min(Math.max(0, Math.floor(extracted.length * 0.2)), Math.max(0, extracted.length - 4));
            const initial = [start, start + 1, start + 2, start + 3].filter((i) => i < extracted.length);
            setSelectedIndices(initial);
          }
        }
      } catch {
        if (!cancelled) setLines([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [track]);

  useEffect(() => {
    if (!track) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [track, onClose]);

  if (!track || typeof document === 'undefined') return null;

  const toggleLine = (idx: number) => {
    setSelectedIndices((prev) => {
      if (prev.includes(idx)) return prev.filter((i) => i !== idx);
      if (prev.length >= 6) return [...prev.slice(1), idx].sort((a, b) => a - b);
      return [...prev, idx].sort((a, b) => a - b);
    });
  };

  const selectedText = selectedIndices.map((i) => lines[i]).filter(Boolean).join('\n');
  const sharePayloadText = selectedText
    ? `“${selectedText}”\n— ${track.title} · ${track.artist}`
    : `${track.title} · ${track.artist}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(sharePayloadText);
      onNotify(lang === 'en' ? 'Lyrics copied to clipboard' : 'คัดลอกเนื้อเพลงเรียบร้อยแล้ว');
      onClose();
    } catch {
      onNotify(lang === 'en' ? 'Unable to copy lyrics' : 'ไม่สามารถคัดลอกเนื้อเพลงได้');
    }
  };

  const handleShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${track.title} — ${track.artist}`,
          text: sharePayloadText,
        });
        onClose();
        return;
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
      }
    }
    await handleCopy();
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'en' ? 'Share Lyrics' : 'แชร์เนื้อเพลง'}
      onClick={onClose}
      className="fixed inset-0 z-[98] flex items-center justify-center bg-black/70 backdrop-blur-md p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-popover-in w-full max-w-md overflow-hidden rounded-3xl bg-white dark:bg-[#15151d] border border-zinc-200 dark:border-white/14 shadow-2xl flex flex-col max-h-[86dvh]"
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-zinc-200 dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Quote size={18} className="text-rose-500 shrink-0" />
            <h3 className="font-display text-base font-bold text-zinc-900 dark:text-white truncate">
              {lang === 'en' ? 'Share Lyrics' : 'แชร์เนื้อเพลง'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'en' ? 'Close' : 'ปิด'}
            className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Quote Card Preview */}
          <div className="rounded-2xl bg-gradient-to-br from-[#2b1020] via-[#191625] to-[#111219] border border-white/12 p-4 text-white shadow-xl space-y-3">
            <div className="flex items-center gap-3">
              <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-black/30">
                <ArtworkImage src={track.artwork} alt={track.title} className="h-full w-full" iconSize={18} />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold">{track.title}</p>
                <p className="truncate text-xs text-white/70">{track.artist}</p>
              </div>
            </div>
            <div className="min-h-[68px] text-sm font-medium leading-relaxed text-white/95 whitespace-pre-line">
              {loading ? (
                <div className="flex items-center gap-2 text-xs text-white/60">
                  <Loader2 size={14} className="animate-spin" />
                  <span>{lang === 'en' ? 'Fetching lyrics...' : 'กำลังโหลดเนื้อเพลง...'}</span>
                </div>
              ) : selectedText ? (
                selectedText
              ) : (
                <span className="text-xs text-white/60">
                  {lines.length > 0
                    ? lang === 'en'
                      ? 'Tap lyric lines below to include up to 6 lines.'
                      : 'แตะเลือกท่อนเนื้อเพลงด้านล่างได้สูงสุด 6 บรรทัด'
                    : lang === 'en'
                    ? 'Synced lyrics unavailable for this song. You can still share the track details.'
                    : 'ยังไม่มีเนื้อเพลงสำหรับเพลงนี้ สามารถแชร์ข้อมูลเพลงแทนได้'}
                </span>
              )}
            </div>
          </div>

          {/* Line selector */}
          {!loading && lines.length > 0 && (
            <div className="space-y-1 max-h-52 overflow-y-auto pr-1">
              <p className="text-[11px] font-semibold text-zinc-500 dark:text-white/55 mb-1.5">
                {lang === 'en'
                  ? `Select lines (${selectedIndices.length}/6)`
                  : `เลือกท่อนที่ต้องการแชร์ (${selectedIndices.length}/6 บรรทัด)`}
              </p>
              {lines.map((line, idx) => {
                const picked = selectedIndices.includes(idx);
                return (
                  <button
                    key={`${idx}-${line.slice(0, 12)}`}
                    type="button"
                    onClick={() => toggleLine(idx)}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition-colors ${
                      picked
                        ? 'bg-rose-500/15 text-rose-600 dark:text-rose-200 font-semibold border border-rose-500/35'
                        : 'bg-zinc-100/70 dark:bg-white/[0.04] text-zinc-700 dark:text-white/80 hover:bg-zinc-200/70 dark:hover:bg-white/[0.08] border border-transparent'
                    }`}
                  >
                    <span className="flex-1">{line}</span>
                    {picked && <Check size={14} className="text-rose-500 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-zinc-200 dark:border-white/[0.08]">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-zinc-300 dark:border-white/15 px-4 text-xs font-semibold text-zinc-800 dark:text-white hover:bg-zinc-100 dark:hover:bg-white/10"
          >
            <Copy size={14} />
            <span>{lang === 'en' ? 'Copy' : 'คัดลอก'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleShare()}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-rose-500 px-5 text-xs font-semibold text-white hover:bg-rose-600"
          >
            <Share2 size={14} />
            <span>{lang === 'en' ? 'Share' : 'แชร์เลย'}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
