import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Download,
  Film,
  Heart,
  Image as ImageIcon,
  Info,
  ListPlus,
  MoreHorizontal,
  MoreVertical,
  Pause,
  Play,
  Plus,
  Shuffle,
  SlidersHorizontal,
  Star,
  VideoOff,
  X,
} from 'lucide-react';
import { useLongPressContextMenu } from '../hooks/useLongPressContextMenu';
import { useI18n } from '../i18n/useTranslation';
import { useTrackAccentColor } from '../hooks/useTrackAccentColor';
import { buildArtistAdaptiveTheme } from '../utils/colorTheme';
import { getArtistTypographySpec } from '../utils/artistTypography';
import {
  type ArtistVisualPref,
  getArtistVisualPref,
  setArtistVisualPref,
  setCachedAlbum,
} from '../utils/mediaCache';
import type {
  AlbumDetail,
  AlbumSummary,
  AnimationLevel,
  ArtistPlaylistItem,
  ArtistProfile,
  MusicVideoItem,
  TrackItem,
} from '../types/music';
import { ArtworkImage } from './ArtworkImage';
import { ExplicitBadge } from './ExplicitBadge';
import { MarqueeText } from './MarqueeText';
import { VerifiedBadge } from './VerifiedBadge';

const ARTIST_MOTION_PREF_KEY = 'heaven_artist_motion_v1';

interface ArtistProfilePageProps {
  profile: ArtistProfile;
  batterySaver: boolean;
  animationLevel?: AnimationLevel;
  suspendMotion?: boolean;
  initialScrollTop?: number;
  currentTrackId?: string;
  isPlaying: boolean;
  isFavorite: (id: string) => boolean;
  isOffline: (id: string) => boolean;
  downloadingIds: Set<string>;
  onBack: () => void;
  onOpenAlbum: (album: AlbumSummary) => void;
  onOpenVideo: (video: MusicVideoItem) => void;
  onPlayTrack: (track: TrackItem, listContext?: TrackItem[]) => void;
  onShuffleTracks: (tracks: TrackItem[]) => void;
  onAddToQueue: (track: TrackItem) => void;
  onToggleFavorite: (track: TrackItem) => void;
  onToggleOffline: (track: TrackItem) => void;
  onOpenTrackMenu?: (track: TrackItem, anchor?: { x: number; y: number }) => void;
}

type CategorySeeAll =
  | { kind: 'albums'; title: string; items: AlbumSummary[] }
  | { kind: 'videos'; title: string; items: MusicVideoItem[] }
  | { kind: 'playlists'; title: string; items: ArtistPlaylistItem[] };

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function getReleaseTypeText(category?: AlbumSummary['category']): string {
  switch (category) {
    case 'single':
      return 'Single';
    case 'ep':
      return 'EP';
    case 'live':
      return 'Live';
    case 'compilation':
      return 'Compilation';
    case 'appears_on':
      return 'Appears On';
    default:
      return 'Album';
  }
}

interface RevealSectionProps {
  children: React.ReactNode;
  batterySaver?: boolean;
  revealKey?: string;
  className?: string;
}

const RevealSection: React.FC<RevealSectionProps> = ({ children, className = '' }) => (
  <section className={className}>{children}</section>
);

interface AlbumCardProps {
  alb: AlbumSummary;
  widthClass?: string;
  useDark: boolean;
  lang: 'th' | 'en';
  onOpenAlbum: (album: AlbumSummary) => void;
  onQuickPlay: (album: AlbumSummary) => void;
}

const AlbumCard: React.FC<AlbumCardProps> = React.memo(
  ({ alb, widthClass = 'w-[152px] sm:w-[176px] lg:w-[192px]', useDark, lang, onOpenAlbum, onQuickPlay }) => (
    <div className={`group relative ${widthClass} shrink-0 snap-start`}>
      <div
        className={`relative aspect-square w-full overflow-hidden rounded-2xl border transition-colors shadow-sm ${
          useDark
            ? 'bg-white/[0.05] border-white/10 group-hover:border-white/25'
            : 'bg-zinc-200 dark:bg-[#14141a] border-zinc-200/80 dark:border-white/[0.08] group-hover:border-zinc-400'
        }`}
      >
        <button
          type="button"
          onClick={() => onOpenAlbum(alb)}
          className="h-full w-full block text-left focus:outline-none"
          aria-label={lang === 'en' ? `Open album ${alb.title}` : `เปิดอัลบั้ม ${alb.title}`}
        >
          <ArtworkImage src={alb.artwork} alt={alb.title} className="h-full w-full" iconSize={32} />
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onQuickPlay(alb);
          }}
          aria-label={lang === 'en' ? `Play ${alb.title}` : `เล่น ${alb.title}`}
          className="absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-black/75 border border-white/15 text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-rose-500 hover:border-rose-400 transition-all active:scale-95"
        >
          <Play size={15} className="fill-current translate-x-[1px]" />
        </button>
      </div>

      <button
        type="button"
        onClick={() => onOpenAlbum(alb)}
        className="mt-2 block w-full text-left focus:outline-none"
      >
        <p
          className={`truncate text-[13px] sm:text-sm font-semibold transition-colors ${
            useDark
              ? 'text-white/95 group-hover:text-rose-300'
              : 'text-zinc-900 group-hover:text-rose-500'
          }`}
        >
          {alb.title}
        </p>
        <p
          className={`mt-0.5 truncate text-xs font-mono-tabular ${
            useDark ? 'text-white/55' : 'text-zinc-500'
          }`}
        >
          {[
            alb.year,
            alb.category === 'ep'
              ? 'EP'
              : alb.category === 'single'
              ? 'Single'
              : alb.trackCount
              ? lang === 'en'
                ? `${alb.trackCount} tracks`
                : `${alb.trackCount} เพลง`
              : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </button>
    </div>
  )
);

AlbumCard.displayName = 'AlbumCard';

interface ArtistStickyHeaderProps {
  sentinelRef: React.RefObject<HTMLDivElement | null>;
  rootRef: React.RefObject<HTMLDivElement | null>;
  profileName: string;
  heroArt?: string;
  useDark: boolean;
  heroFadeBottomColor: string;
  accentHex: string;
  verifiedLabel: string;
  backLabel: string;
  playLabel: string;
  resetKey: string;
  onBack: () => void;
  onPlayAll: () => void;
  onStickyVisibilityChange: (visible: boolean) => void;
}

const ArtistStickyHeader: React.FC<ArtistStickyHeaderProps> = React.memo(
  ({
    sentinelRef,
    rootRef,
    profileName,
    heroArt,
    useDark,
    heroFadeBottomColor,
    accentHex,
    verifiedLabel,
    backLabel,
    playLabel,
    resetKey,
    onBack,
    onPlayAll,
    onStickyVisibilityChange,
  }) => {
    const [visible, setVisible] = useState(false);

    useEffect(() => {
      const sentinel = sentinelRef.current;
      const scrollContainer = rootRef.current?.closest('main') || null;
      if (!sentinel || typeof IntersectionObserver === 'undefined') return;

      if (scrollContainer && sentinel) {
        const sRect = sentinel.getBoundingClientRect();
        const initialVisible = sRect.top < 80 && scrollContainer.scrollTop > 120;
        setVisible(initialVisible);
        onStickyVisibilityChange(initialVisible);
      }

      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const nextVisible = !entry.isIntersecting && entry.boundingClientRect.top < 80;
            setVisible((prev) => {
              if (prev !== nextVisible) {
                onStickyVisibilityChange(nextVisible);
              }
              return nextVisible;
            });
          }
        },
        { root: scrollContainer, threshold: 0 }
      );
      observer.observe(sentinel);
      return () => observer.disconnect();
    }, [sentinelRef, rootRef, resetKey, onStickyVisibilityChange]);

    return (
      <div
        className={`sticky top-0 z-30 -mx-4 sm:-mx-6 lg:-mx-10 -mb-12 px-4 sm:px-6 lg:px-10 h-12 flex items-center justify-between gap-3 border-b will-change-[opacity] transition-opacity duration-150 ${
          useDark ? 'border-white/[0.08]' : 'border-zinc-200/80'
        } ${
          visible
            ? 'opacity-100 pointer-events-auto'
            : 'opacity-0 pointer-events-none'
        }`}
        style={{
          backgroundColor: useDark ? heroFadeBottomColor : 'rgba(245, 246, 248, 0.97)',
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label={backLabel}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
              useDark
                ? 'bg-white/[0.1] text-white hover:bg-white/[0.18]'
                : 'bg-zinc-200/80 text-zinc-900 hover:bg-zinc-300'
            }`}
          >
            <ArrowLeft size={16} />
          </button>
          <span className="h-7 w-7 shrink-0 overflow-hidden rounded-full border border-white/20 bg-black/25">
            <ArtworkImage src={heroArt} alt={profileName} priority className="h-full w-full" iconSize={14} />
          </span>
          <span className={`truncate font-display text-sm sm:text-base font-bold ${useDark ? 'text-white' : 'text-zinc-900'}`}>
            {profileName}
          </span>
          <VerifiedBadge size={14} title={verifiedLabel} />
        </div>

        <button
          type="button"
          onClick={onPlayAll}
          aria-label={`${playLabel} ${profileName}`}
          className="flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 shrink-0"
          style={{ backgroundColor: accentHex }}
        >
          <Play size={13} className="fill-current" />
          <span>{playLabel}</span>
        </button>
      </div>
    );
  }
);

ArtistStickyHeader.displayName = 'ArtistStickyHeader';

interface CarouselRowProps {
  title: string;
  count: number;
  batterySaver: boolean;
  revealKey?: string;
  useDarkSurface?: boolean;
  lang: 'th' | 'en';
  onSeeAll: () => void;
  children: React.ReactNode;
}

const CarouselRow: React.FC<CarouselRowProps> = React.memo(({
  title,
  count,
  batterySaver,
  revealKey,
  useDarkSurface = false,
  lang,
  onSeeAll,
  children,
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  const scrollByAmount = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(280, el.clientWidth * 0.72);
    el.scrollBy({ left: dir * step, behavior: batterySaver ? 'auto' : 'smooth' });
  };

  return (
    <RevealSection batterySaver={batterySaver} revealKey={revealKey} className="space-y-3.5">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onSeeAll}
          className="group inline-flex items-center gap-1.5 text-left focus:outline-none"
        >
          <h2
            className={`font-display text-lg sm:text-xl font-bold tracking-tight transition-colors ${
              useDarkSurface
                ? 'text-white group-hover:text-rose-300'
                : 'text-zinc-900 dark:text-white group-hover:text-rose-500 dark:group-hover:text-rose-400'
            }`}
          >
            {title}
          </h2>
          <ChevronRight
            size={18}
            className={`transition-all group-hover:translate-x-0.5 ${
              useDarkSurface
                ? 'text-white/50 group-hover:text-rose-300'
                : 'text-zinc-400 dark:text-white/45 group-hover:text-rose-500 dark:group-hover:text-rose-400'
            }`}
          />
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => scrollByAmount(-1)}
            aria-label={lang === 'en' ? `Scroll ${title} left` : `เลื่อน${title}ไปทางซ้าย`}
            className={`hidden md:flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
              useDarkSurface
                ? 'bg-white/[0.08] text-white/75 hover:bg-white/[0.16] hover:text-white'
                : 'bg-zinc-200/70 dark:bg-white/[0.06] text-zinc-700 dark:text-white/70 hover:bg-zinc-300/80 dark:hover:bg-white/[0.14] hover:text-zinc-900 dark:hover:text-white'
            }`}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            onClick={() => scrollByAmount(1)}
            aria-label={lang === 'en' ? `Scroll ${title} right` : `เลื่อน${title}ไปทางขวา`}
            className={`hidden md:flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
              useDarkSurface
                ? 'bg-white/[0.08] text-white/75 hover:bg-white/[0.16] hover:text-white'
                : 'bg-zinc-200/70 dark:bg-white/[0.06] text-zinc-700 dark:text-white/70 hover:bg-zinc-300/80 dark:hover:bg-white/[0.14] hover:text-zinc-900 dark:hover:text-white'
            }`}
          >
            <ChevronRight size={16} />
          </button>
          <button
            type="button"
            onClick={onSeeAll}
            className={`ml-1 inline-flex h-8 items-center rounded-full px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
              useDarkSurface
                ? 'text-white/70 hover:bg-white/[0.1] hover:text-white'
                : 'text-zinc-600 dark:text-white/65 hover:bg-zinc-200/70 dark:hover:bg-white/[0.08] hover:text-zinc-900 dark:hover:text-white'
            }`}
          >
            {lang === 'en' ? `See All (${count})` : `ดูทั้งหมด (${count})`}
          </button>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="no-scrollbar flex gap-3.5 sm:gap-4 overflow-x-auto pb-1 snap-x snap-mandatory scroll-smooth"
      >
        {children}
      </div>
    </RevealSection>
  );
});

CarouselRow.displayName = 'CarouselRow';

interface AlbumCarouselSectionProps {
  title: string;
  items: AlbumSummary[];
  batterySaver: boolean;
  revealKey: string;
  useDarkSurface: boolean;
  lang: 'th' | 'en';
  onOpenAlbum: (album: AlbumSummary) => void;
  onQuickPlay: (album: AlbumSummary) => void;
  onSeeAllCategory: (cat: CategorySeeAll) => void;
}

const AlbumCarouselSection: React.FC<AlbumCarouselSectionProps> = React.memo(
  ({ title, items, batterySaver, revealKey, useDarkSurface, lang, onOpenAlbum, onQuickPlay, onSeeAllCategory }) => {
    const handleSeeAll = useCallback(() => {
      onSeeAllCategory({ kind: 'albums', title, items });
    }, [onSeeAllCategory, title, items]);

    return (
      <CarouselRow
        title={title}
        count={items.length}
        batterySaver={batterySaver}
        revealKey={revealKey}
        useDarkSurface={useDarkSurface}
        lang={lang}
        onSeeAll={handleSeeAll}
      >
        {items.map((alb) => (
          <AlbumCard
            key={alb.id || alb.title}
            alb={alb}
            useDark={useDarkSurface}
            lang={lang}
            onOpenAlbum={onOpenAlbum}
            onQuickPlay={onQuickPlay}
          />
        ))}
      </CarouselRow>
    );
  }
);

AlbumCarouselSection.displayName = 'AlbumCarouselSection';

interface ArtistTopSongRowProps {
  track: TrackItem;
  tracksContext: TrackItem[];
  subtitle: string;
  matchedAlbum?: AlbumSummary;
  isCurrent: boolean;
  isPlaying: boolean;
  fav: boolean;
  off: boolean;
  isDownloading: boolean;
  menuOpen: boolean;
  useDark: boolean;
  batterySaver: boolean;
  lang: 'th' | 'en';
  longPressHandlers: ReturnType<ReturnType<typeof useLongPressContextMenu<TrackItem>>['getHandlers']>;
  onPlayTrack: (track: TrackItem, listContext?: TrackItem[]) => void;
  onAddToQueue: (track: TrackItem) => void;
  onToggleFavorite: (track: TrackItem) => void;
  onToggleOffline: (track: TrackItem) => void;
  onOpenAlbum: (album: AlbumSummary) => void;
  onOpenTrackMenu?: (track: TrackItem, anchor?: { x: number; y: number }) => void;
  onToggleSongMenu: (trackId: string | null) => void;
}

const ArtistTopSongRow: React.FC<ArtistTopSongRowProps> = React.memo(
  ({
    track,
    tracksContext,
    subtitle,
    matchedAlbum,
    isCurrent,
    isPlaying,
    fav,
    off,
    isDownloading,
    menuOpen,
    useDark,
    batterySaver,
    lang,
    longPressHandlers,
    onPlayTrack,
    onAddToQueue,
    onToggleFavorite,
    onToggleOffline,
    onOpenAlbum,
    onOpenTrackMenu,
    onToggleSongMenu,
  }) => {
    const [hovered, setHovered] = useState(false);

    return (
      <div
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        {...longPressHandlers}
        className={`group relative flex items-center gap-3 rounded-xl px-2 py-2 border transition-colors ${
          isCurrent
            ? useDark
              ? 'bg-white/14 border-white/25'
              : 'bg-white border-rose-500/40 shadow-sm'
            : useDark
            ? 'bg-transparent border-transparent hover:bg-white/[0.07]'
            : 'bg-transparent border-transparent hover:bg-zinc-200/60'
        }`}
      >
        <button
          type="button"
          onClick={() => onPlayTrack(track, tracksContext)}
          className="flex min-w-0 flex-1 items-center gap-3 text-left focus:outline-none"
        >
          <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-black/25">
            <ArtworkImage src={track.artwork} alt={track.title} className="h-full w-full" iconSize={18} />
            <div
              className={`absolute inset-0 flex items-center justify-center bg-black/45 transition-opacity ${
                isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
              }`}
            >
              {isCurrent && isPlaying ? (
                <div className="flex items-end gap-[2px] h-3.5" aria-hidden="true">
                  <span className="w-[3px] bg-rose-400 rounded-full h-2.5 animate-pulse" />
                  <span className="w-[3px] bg-rose-400 rounded-full h-3.5 animate-pulse" />
                  <span className="w-[3px] bg-rose-400 rounded-full h-2 animate-pulse" />
                </div>
              ) : (
                <Play size={14} className="fill-white text-white" />
              )}
            </div>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <MarqueeText
                as="p"
                text={track.title}
                hovered={hovered}
                disabled={batterySaver}
                touchCycle={isCurrent}
                className={`text-sm font-semibold ${
                  isCurrent
                    ? useDark
                      ? 'text-rose-300'
                      : 'text-rose-500'
                    : useDark
                    ? 'text-white'
                    : 'text-zinc-900'
                }`}
              />
              {track.explicit && <ExplicitBadge variant={useDark ? 'on-dark' : 'auto'} />}
            </div>
            <p className={`mt-0.5 truncate text-xs ${useDark ? 'text-white/60' : 'text-zinc-500'}`}>
              {subtitle || track.artist}
            </p>
          </div>
        </button>

        <span className={`hidden sm:inline font-mono-tabular text-xs shrink-0 ${useDark ? 'text-white/45' : 'text-zinc-400'}`}>
          {formatDuration(track.duration)}
        </span>

        <div data-ignore-longpress="true" className="relative shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (onOpenTrackMenu) {
                const rect = e.currentTarget.getBoundingClientRect();
                onOpenTrackMenu(track, { x: rect.right, y: rect.bottom });
                return;
              }
              onToggleSongMenu(menuOpen ? null : track.id);
            }}
            aria-label={lang === 'en' ? `Options for ${track.title}` : `ตัวเลือกสำหรับ ${track.title}`}
            className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
              useDark
                ? 'text-white/55 hover:bg-white/12 hover:text-white'
                : 'text-zinc-400 hover:bg-zinc-200 hover:text-zinc-900'
            }`}
          >
            <MoreVertical size={16} />
          </button>

          {menuOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="animate-popover-in absolute right-0 top-11 z-30 w-48 overflow-hidden rounded-2xl bg-white/95 dark:bg-[#181820]/95 backdrop-blur-xl border border-zinc-200 dark:border-white/12 p-1.5 shadow-2xl text-zinc-900 dark:text-white"
            >
              <button
                type="button"
                onClick={() => {
                  onToggleSongMenu(null);
                  onPlayTrack(track, tracksContext);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-zinc-100 dark:hover:bg-white/10"
              >
                <Play size={14} />
                <span>{lang === 'en' ? 'Play Now' : 'เล่นตอนนี้'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleSongMenu(null);
                  onAddToQueue(track);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-zinc-100 dark:hover:bg-white/10"
              >
                <ListPlus size={14} />
                <span>{lang === 'en' ? 'Add to Queue' : 'เพิ่มลงในคิว'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleSongMenu(null);
                  onToggleFavorite(track);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-zinc-100 dark:hover:bg-white/10"
              >
                <Heart size={14} className={fav ? 'fill-rose-500 text-rose-500' : ''} />
                <span>
                  {fav
                    ? lang === 'en'
                      ? 'Remove Favorite'
                      : 'นำออกจากถูกใจ'
                    : lang === 'en'
                    ? 'Add to Favorites'
                    : 'เพิ่มในเพลงโปรด'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleSongMenu(null);
                  onToggleOffline(track);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-zinc-100 dark:hover:bg-white/10"
              >
                {off ? (
                  <CheckCircle2 size={14} className="text-emerald-500 dark:text-emerald-400" />
                ) : (
                  <Download size={14} />
                )}
                <span>
                  {isDownloading
                    ? lang === 'en'
                      ? 'Saving...'
                      : 'กำลังบันทึก...'
                    : off
                    ? lang === 'en'
                      ? 'Remove Offline'
                      : 'ลบไฟล์ออฟไลน์'
                    : lang === 'en'
                    ? 'Save Offline'
                    : 'บันทึกฟังออฟไลน์'}
                </span>
              </button>
              {matchedAlbum && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleSongMenu(null);
                    onOpenAlbum(matchedAlbum);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-zinc-100 dark:hover:bg-white/10"
                >
                  <Disc3 size={14} />
                  <span>{lang === 'en' ? 'View Album' : 'เปิดดูอัลบั้ม'}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
);

ArtistTopSongRow.displayName = 'ArtistTopSongRow';

const ArtistProfilePageComponent: React.FC<ArtistProfilePageProps> = ({
  profile,
  batterySaver,
  animationLevel = 'rich',
  suspendMotion = false,
  initialScrollTop,
  currentTrackId,
  isPlaying,
  isFavorite,
  isOffline,
  downloadingIds,
  onBack,
  onOpenAlbum,
  onOpenVideo,
  onPlayTrack,
  onShuffleTracks,
  onAddToQueue,
  onToggleFavorite,
  onToggleOffline,
  onOpenTrackMenu,
}) => {
  const { t, lang } = useI18n();
  const { getHandlers: getTrackLongPressHandlers } = useLongPressContextMenu<TrackItem>(
    onOpenTrackMenu ? (track, anchor) => onOpenTrackMenu(track, anchor) : undefined
  );
  const rootRef = useRef<HTMLDivElement | null>(null);
  const heroWrapRef = useRef<HTMLDivElement | null>(null);
  const heroMediaRef = useRef<HTMLDivElement | null>(null);
  const heroTextRef = useRef<HTMLDivElement | null>(null);
  const heroSentinelRef = useRef<HTMLDivElement | null>(null);
  const motionVideoRef = useRef<HTMLVideoElement | null>(null);
  const stickyVisibleRef = useRef(false);
  const lastAppliedProfileNameRef = useRef<string | null>(null);
  const savedBeforeSeeAllRef = useRef<number | null>(null);

  const [heroMenuOpen, setHeroMenuOpen] = useState(false);
  const [visualMenuOpen, setVisualMenuOpen] = useState(false);
  const [infoModalOpen, setInfoModalOpen] = useState(false);
  const [activeSongMenuId, setActiveSongMenuId] = useState<string | null>(null);
  const [showAllTopSongs, setShowAllTopSongs] = useState(false);
  const [seeAllCategory, setSeeAllCategory] = useState<CategorySeeAll | null>(null);
  const [bioExpanded, setBioExpanded] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const [hasEntered, setHasEntered] = useState<boolean>(() => Boolean(batterySaver));
  const [detectedHeroWide, setDetectedHeroWide] = useState<boolean>(Boolean(profile.heroIsWide));
  const [appIsDark, setAppIsDark] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : true
  );
  const [isArtistFav, setIsArtistFav] = useState(false);
  const [visualPref, setVisualPref] = useState<ArtistVisualPref | null>(() =>
    getArtistVisualPref(profile.name)
  );
  const [customVideoInput, setCustomVideoInput] = useState('');
  const [motionEnabled, setMotionEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(ARTIST_MOTION_PREF_KEY);
      if (saved === 'false') return false;
    } catch {
      // ignore
    }
    return true;
  });
  const [motionVideoReady, setMotionVideoReady] = useState(false);
  const [motionVideoError, setMotionVideoError] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' ? Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) : false
  );
  const [lowBatteryMode, setLowBatteryMode] = useState(false);

  useEffect(() => {
    setIsArtistFav(false);
    const savedPref = getArtistVisualPref(profile.name);
    setVisualPref(savedPref);
    setCustomVideoInput(savedPref?.mode === 'custom_video' ? savedPref.videoUrl || '' : '');
    setVisualMenuOpen(false);
  }, [profile.name]);

  useEffect(() => {
    setDetectedHeroWide(Boolean(profile.heroIsWide));
    setInfoModalOpen(false);
    setMotionVideoReady(false);
    setMotionVideoError(false);
  }, [profile.name, profile.artwork, profile.heroBackdrop, profile.heroIsWide, profile.motionVideoUrl, visualPref?.videoUrl, visualPref?.mode]);

  useEffect(() => {
    if (batterySaver) {
      setHasEntered(true);
      return;
    }
    setHasEntered(false);
    const timer = window.setTimeout(() => setHasEntered(true), 360);
    return () => window.clearTimeout(timer);
  }, [profile.name, batterySaver]);

  useEffect(() => {
    try {
      localStorage.setItem(ARTIST_MOTION_PREF_KEY, String(motionEnabled));
    } catch {
      // ignore
    }
  }, [motionEnabled]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReducedMotion(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const nav = typeof navigator !== 'undefined'
      ? (navigator as Navigator & { getBattery?: () => Promise<{ level: number; charging: boolean; addEventListener?: (t: string, cb: () => void) => void; removeEventListener?: (t: string, cb: () => void) => void }> })
      : null;
    if (!nav?.getBattery) return;
    let mounted = true;
    let batteryRef: { level: number; charging: boolean; addEventListener?: (t: string, cb: () => void) => void; removeEventListener?: (t: string, cb: () => void) => void } | null = null;
    const updateBattery = () => {
      if (!mounted || !batteryRef) return;
      setLowBatteryMode(!batteryRef.charging && batteryRef.level <= 0.2);
    };
    nav.getBattery().then((bat) => {
      if (!mounted) return;
      batteryRef = bat;
      updateBattery();
      bat.addEventListener?.('levelchange', updateBattery);
      bat.addEventListener?.('chargingchange', updateBattery);
    }).catch(() => {});
    return () => {
      mounted = false;
      batteryRef?.removeEventListener?.('levelchange', updateBattery);
      batteryRef?.removeEventListener?.('chargingchange', updateBattery);
    };
  }, []);

  useEffect(() => {
    if (!infoModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInfoModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [infoModalOpen]);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const html = document.documentElement;
    const observer = new MutationObserver(() => {
      setAppIsDark(html.classList.contains('dark'));
    });
    observer.observe(html, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  const displayBio = useMemo(() => {
    const raw = profile.bio || '';
    if (lang === 'en' && raw.startsWith('รวมผลงานเพลงยอดนิยมและอัลบั้มทั้งหมดของ ')) {
      return `Top songs, albums, and essentials from ${profile.name}.`;
    }
    return raw;
  }, [profile.bio, profile.name, lang]);

  // Lock hero & avatar image identically to the artist's primary locked artwork
  const heroArt = profile.artwork || profile.heroBackdrop;

  const availableVideoClips = useMemo(() => {
    const seenUrls = new Set<string>();
    const clips: Array<{ id: string; title: string; year?: string; url: string }> = [];
    for (const mv of profile.musicVideos || []) {
      if (!mv.previewUrl || seenUrls.has(mv.previewUrl)) continue;
      seenUrls.add(mv.previewUrl);
      clips.push({ id: mv.id, title: mv.title, year: mv.year, url: mv.previewUrl });
    }
    if (profile.motionVideoUrl && !seenUrls.has(profile.motionVideoUrl)) {
      clips.unshift({
        id: 'default-motion',
        title: lang === 'en' ? 'Featured Artist Clip' : 'คลิปหลักของศิลปิน',
        url: profile.motionVideoUrl,
      });
    }
    return clips;
  }, [profile.musicVideos, profile.motionVideoUrl, lang]);

  const defaultMotionVideoUrl = useMemo(
    () =>
      profile.motionVideoUrl ||
      profile.musicVideos?.find((mv) => Boolean(mv.previewUrl))?.previewUrl ||
      '',
    [profile.motionVideoUrl, profile.musicVideos]
  );

  const isVisualLockedOrOff = visualPref?.mode === 'locked_photo' || visualPref?.mode === 'off';
  const motionVideoUrl = useMemo(() => {
    if (isVisualLockedOrOff) return '';
    if (visualPref?.mode === 'custom_video' && visualPref.videoUrl) {
      return visualPref.videoUrl;
    }
    return defaultMotionVideoUrl;
  }, [isVisualLockedOrOff, visualPref, defaultMotionVideoUrl]);

  const isPowerSaving = batterySaver || animationLevel === 'minimal' || prefersReducedMotion || lowBatteryMode || suspendMotion;
  const hasMotionVideo = Boolean(motionVideoUrl) && !motionVideoError;
  const isMotionLoopActive = motionEnabled && hasMotionVideo && !isPowerSaving && !isVisualLockedOrOff;

  const applyArtistVisualPreference = useCallback(
    (nextPref: Omit<ArtistVisualPref, 'updatedAt'> | null) => {
      setArtistVisualPref(profile.name, nextPref);
      const updated = getArtistVisualPref(profile.name);
      setVisualPref(updated);
      setMotionVideoError(false);
      setMotionVideoReady(false);
      if (nextPref?.mode === 'custom_video') {
        setMotionEnabled(true);
      }
      setVisualMenuOpen(false);
    },
    [profile.name]
  );

  const syncMotionPlayback = useCallback(() => {
    const videoEl = motionVideoRef.current;
    if (!videoEl) return;
    if (!isMotionLoopActive || stickyVisibleRef.current || document.hidden) {
      videoEl.pause();
    } else {
      videoEl.play().catch(() => {});
    }
  }, [isMotionLoopActive]);

  useEffect(() => {
    syncMotionPlayback();
    document.addEventListener('visibilitychange', syncMotionPlayback);
    return () => {
      document.removeEventListener('visibilitychange', syncMotionPlayback);
    };
  }, [syncMotionPlayback]);

  const handleStickyVisibilityChange = useCallback(
    (visible: boolean) => {
      stickyVisibleRef.current = visible;
      syncMotionPlayback();
    },
    [syncMotionPlayback]
  );

  const isHeroWide = Boolean(profile.heroIsWide || detectedHeroWide);
  const handleHeroDimensions = useCallback((w: number, h: number) => {
    if (h > 0 && w / h >= 1.25) {
      setDetectedHeroWide(true);
    }
  }, []);

  const artistTypography = useMemo(
    () => getArtistTypographySpec(profile.name, profile.genre),
    [profile.name, profile.genre]
  );

  const artistTheme = useTrackAccentColor(heroArt, '#f43f5e', false, false);
  const adaptive = useMemo(
    () => buildArtistAdaptiveTheme(artistTheme.rgb, appIsDark, artistTheme.avgBrightness),
    [artistTheme.rgb, appIsDark, artistTheme.avgBrightness]
  );
  const useDark = adaptive.useDarkAtmosphere;

  const handleBack = useCallback(() => {
    if (batterySaver) {
      onBack();
      return;
    }
    setIsExiting(true);
    window.setTimeout(() => {
      onBack();
    }, 190);
  }, [batterySaver, onBack]);

  // Reset transient submenus only when opening a different artist, and restore saved scroll when returning from an album
  useEffect(() => {
    setSeeAllCategory(null);
    setShowAllTopSongs(false);
    setHeroMenuOpen(false);
    setActiveSongMenuId(null);
    stickyVisibleRef.current = false;

    const scrollContainer = rootRef.current?.closest('main');
    if (scrollContainer) {
      if (typeof initialScrollTop === 'number' && initialScrollTop > 0) {
        window.requestAnimationFrame(() => {
          scrollContainer.scrollTop = initialScrollTop;
        });
      } else if (lastAppliedProfileNameRef.current !== profile.name) {
        scrollContainer.scrollTop = 0;
      }
    }
    lastAppliedProfileNameRef.current = profile.name;
  }, [profile.name, initialScrollTop]);

  // Scroll-linked GPU-composited parallax, scale settle & opacity fade on Hero Cover (zero per-frame blur or React re-renders)
  useEffect(() => {
    const rootEl = rootRef.current;
    const scrollContainer = rootEl?.closest('main');

    const prefersReduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (!scrollContainer || batterySaver || prefersReduced || seeAllCategory) {
      if (heroMediaRef.current) {
        heroMediaRef.current.style.transform = 'translate3d(0, 0, 0) scale(1)';
        heroMediaRef.current.style.opacity = '1';
      }
      if (heroTextRef.current) {
        heroTextRef.current.style.opacity = '1';
      }
      return;
    }

    let rafId = 0;
    let lockedAtBottom = false;
    const updateHero = () => {
      rafId = 0;
      const heroEl = heroWrapRef.current;
      const mediaEl = heroMediaRef.current;
      const textEl = heroTextRef.current;
      if (!heroEl || !mediaEl || !textEl) return;

      const heroH = Math.max(260, heroEl.offsetHeight);
      const rawTop = scrollContainer.scrollTop;
      if (rawTop >= heroH && lockedAtBottom) return;

      const sy = Math.max(0, Math.min(heroH, rawTop));
      lockedAtBottom = rawTop >= heroH;
      const p = sy / heroH;

      const translateY = Math.min(28, sy * 0.045).toFixed(1);
      const scale = (1.03 - p * 0.015).toFixed(4);
      const mediaOpacity = Math.max(0.76, 1 - p * 0.24).toFixed(3);

      mediaEl.style.transform = `translate3d(0, ${translateY}px, 0) scale(${scale})`;
      mediaEl.style.opacity = mediaOpacity;

      const fadeProgress = Math.max(0, (sy - heroH * 0.55) / (heroH * 0.45));
      textEl.style.opacity = Math.max(0, 1 - fadeProgress).toFixed(3);
    };

    const onScroll = () => {
      if (!rafId) {
        rafId = requestAnimationFrame(updateHero);
      }
    };

    updateHero();
    scrollContainer.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scrollContainer.removeEventListener('scroll', onScroll);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [profile.name, batterySaver, seeAllCategory]);

  // Close menus on outside click
  useEffect(() => {
    if (!heroMenuOpen && !activeSongMenuId && !visualMenuOpen) return;
    const closeMenus = () => {
      setHeroMenuOpen(false);
      setVisualMenuOpen(false);
      setActiveSongMenuId(null);
    };
    window.addEventListener('click', closeMenus);
    return () => window.removeEventListener('click', closeMenus);
  }, [heroMenuOpen, activeSongMenuId, visualMenuOpen]);

  const safeAlbums = useMemo(() => (Array.isArray(profile?.albums) ? profile.albums : []), [profile?.albums]);
  const safeTracks = useMemo(() => (Array.isArray(profile?.tracks) ? profile.tracks : []), [profile?.tracks]);

  const featuredRelease = useMemo(
    () => safeAlbums[0] || profile?.singlesAndEps?.[0] || null,
    [safeAlbums, profile?.singlesAndEps]
  );

  const albumYearByTitle = useMemo(() => {
    const map = new Map<string, AlbumSummary>();
    const pool = [
      ...safeAlbums,
      ...(profile?.singlesAndEps || []),
      ...(profile?.liveAlbums || []),
      ...(profile?.compilations || []),
      ...(profile?.appearsOn || []),
    ];
    for (const alb of pool) {
      if (alb?.title) {
        map.set(alb.title.toLowerCase(), alb);
      }
    }
    return map;
  }, [safeAlbums, profile?.singlesAndEps, profile?.liveAlbums, profile?.compilations, profile?.appearsOn]);

  const artistIsCurrentlyPlaying = useMemo(
    () => Boolean(currentTrackId && isPlaying && safeTracks.some((t) => t?.id === currentTrackId)),
    [currentTrackId, isPlaying, safeTracks]
  );

  const handlePlayAllTop = useCallback(() => {
    if (safeTracks.length > 0) {
      onPlayTrack(safeTracks[0], safeTracks);
    } else if (featuredRelease?.tracks?.length) {
      onPlayTrack(featuredRelease.tracks[0], featuredRelease.tracks);
    }
  }, [safeTracks, featuredRelease, onPlayTrack]);

  const handleShuffleArtist = useCallback(() => {
    if (safeTracks.length > 0) {
      onShuffleTracks(safeTracks);
    } else if (featuredRelease?.tracks?.length) {
      onShuffleTracks(featuredRelease.tracks);
    }
  }, [safeTracks, featuredRelease, onShuffleTracks]);

  const handleQuickPlayRelease = useCallback(
    async (release: AlbumSummary) => {
      if (release.tracks && release.tracks.length > 0) {
        onPlayTrack(release.tracks[0], release.tracks);
        return;
      }
      try {
        const tHint = release.title ? `&title=${encodeURIComponent(release.title)}` : '';
        const aHint = release.artist ? `&artist=${encodeURIComponent(release.artist)}` : '';
        const res = await fetch(`/api/album?id=${encodeURIComponent(release.id)}${tHint}${aHint}`);
        if (!res.ok) throw new Error('Album fetch failed');
        const data: AlbumDetail = await res.json();
        if (data?.tracks?.length > 0) {
          setCachedAlbum(release.id, lang, data);
          onPlayTrack(data.tracks[0], data.tracks);
          return;
        }
      } catch {
        // fallback below
      }
      onOpenAlbum(release);
    },
    [onPlayTrack, onOpenAlbum, lang]
  );

  const openSeeAllCategory = useCallback((cat: CategorySeeAll) => {
    const scrollContainer = rootRef.current?.closest('main');
    savedBeforeSeeAllRef.current = scrollContainer ? scrollContainer.scrollTop : 0;
    if (scrollContainer) scrollContainer.scrollTop = 0;
    setSeeAllCategory(cat);
  }, []);

  const closeSeeAllCategory = useCallback(() => {
    setSeeAllCategory(null);
    const restoreTop = savedBeforeSeeAllRef.current;
    if (restoreTop !== null) {
      window.requestAnimationFrame(() => {
        const scrollContainer = rootRef.current?.closest('main');
        if (scrollContainer) scrollContainer.scrollTop = restoreTop;
      });
    }
  }, []);

  const renderAlbumCard = useCallback(
    (alb: AlbumSummary, widthClass = 'w-[152px] sm:w-[176px] lg:w-[192px]') => (
      <AlbumCard
        key={alb.id || alb.title}
        alb={alb}
        widthClass={widthClass}
        useDark={useDark}
        lang={lang}
        onOpenAlbum={onOpenAlbum}
        onQuickPlay={handleQuickPlayRelease}
      />
    ),
    [useDark, lang, onOpenAlbum, handleQuickPlayRelease]
  );

  // Category "See All" Subview
  if (seeAllCategory) {
    const allCategoryItems = seeAllCategory.items;
    return (
      <div
        ref={rootRef}
        className={`-mx-4 sm:-mx-6 lg:-mx-10 -mt-5 min-h-[calc(100dvh-70px)] px-4 sm:px-6 lg:px-10 pt-5 pb-24 md:pb-16 space-y-6 ${
          useDark ? 'text-white' : 'text-zinc-900'
        } ${!batterySaver ? 'animate-view-expand' : ''}`}
        style={{
          backgroundColor: useDark ? '#09090c' : '#f5f6f8',
          backgroundImage: adaptive.pageBackgroundCss,
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={closeSeeAllCategory}
            className={`inline-flex h-11 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors shadow-sm ${
              useDark
                ? 'bg-white/[0.08] border-white/12 text-white/90 hover:bg-white/[0.15] hover:text-white'
                : 'bg-white border-zinc-200 text-zinc-800 hover:text-zinc-950'
            }`}
          >
            <ArrowLeft size={16} />
            <span>{lang === 'en' ? `Back to ${profile.name}` : `กลับไปหน้า ${profile.name}`}</span>
          </button>
          <span className={`text-xs font-mono-tabular ${useDark ? 'text-white/60' : 'text-zinc-500'}`}>
            {lang === 'en' ? `${allCategoryItems.length} items` : `${allCategoryItems.length} รายการ`}
          </span>
        </div>

        <div>
          <h1 className={`font-display text-2xl sm:text-3xl font-bold tracking-tight ${useDark ? 'text-white' : 'text-zinc-900'}`}>
            {seeAllCategory.title}
          </h1>
          <p className={`mt-1 text-sm ${useDark ? 'text-white/60' : 'text-zinc-600'}`}>{profile.name}</p>
        </div>

        {seeAllCategory.kind === 'albums' && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-5">
            {(allCategoryItems as AlbumSummary[]).map((alb) => renderAlbumCard(alb, 'w-full'))}
          </div>
        )}

        {seeAllCategory.kind === 'videos' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {(allCategoryItems as MusicVideoItem[]).map((mv) => (
              <button
                key={mv.id}
                type="button"
                onClick={() => onOpenVideo(mv)}
                className="group text-left focus:outline-none"
              >
                <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-black/25 border border-white/10 group-hover:border-white/25 transition-colors">
                  <ArtworkImage src={mv.artwork} alt={mv.title} className="h-full w-full" iconSize={34} />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                  <div className="absolute bottom-3 left-3 flex h-10 w-10 items-center justify-center rounded-full bg-black/70 border border-white/25 text-white group-hover:bg-rose-500 transition-colors">
                    <Play size={16} className="fill-current translate-x-[1px]" />
                  </div>
                  {mv.duration && (
                    <span className="absolute bottom-3 right-3 rounded-md bg-black/70 px-2 py-0.5 text-[11px] font-mono-tabular text-white/90">
                      {formatDuration(mv.duration)}
                    </span>
                  )}
                </div>
                <p className={`mt-2.5 truncate text-sm font-semibold ${useDark ? 'text-white group-hover:text-rose-300' : 'text-zinc-900 group-hover:text-rose-500'} transition-colors`}>
                  {mv.title}
                </p>
                <p className={`truncate text-xs font-mono-tabular ${useDark ? 'text-white/55' : 'text-zinc-500'}`}>
                  {[mv.artist, mv.year].filter(Boolean).join(' · ')}
                </p>
              </button>
            ))}
          </div>
        )}

        {seeAllCategory.kind === 'playlists' && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-5">
            {(allCategoryItems as ArtistPlaylistItem[]).map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => pl.tracks.length > 0 && onPlayTrack(pl.tracks[0], pl.tracks)}
                className="group text-left focus:outline-none"
              >
                <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-black/25 border border-white/10 group-hover:border-white/25 transition-colors">
                  <ArtworkImage src={pl.artwork} alt={pl.title} className="h-full w-full" iconSize={32} />
                  <div className="absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-black/75 border border-white/15 text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100 group-hover:bg-rose-500 transition-all">
                    <Play size={15} className="fill-current translate-x-[1px]" />
                  </div>
                </div>
                <p className={`mt-2 truncate text-sm font-semibold ${useDark ? 'text-white group-hover:text-rose-300' : 'text-zinc-900 group-hover:text-rose-500'} transition-colors`}>
                  {pl.title}
                </p>
                <p className={`mt-0.5 line-clamp-2 text-xs ${useDark ? 'text-white/55' : 'text-zinc-500'}`}>{pl.subtitle}</p>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  const displayedTopSongs = showAllTopSongs ? safeTracks : safeTracks.slice(0, 8);

  return (
    <div
      ref={rootRef}
      data-testid="artist-profile-canvas"
      data-dark-atmosphere={useDark ? 'true' : 'false'}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) setHasEntered(true);
      }}
      className={`-mx-4 sm:-mx-6 lg:-mx-10 -mt-5 min-h-[calc(100dvh-70px)] px-4 sm:px-6 lg:px-10 pb-24 md:pb-16 ${
        useDark ? 'text-white' : 'text-zinc-900'
      } ${isExiting ? 'animate-page-exit' : !batterySaver && !hasEntered ? 'animate-page-expand' : ''}`}
      style={{
        backgroundColor: useDark ? '#09090c' : '#f5f6f8',
        backgroundImage: adaptive.pageBackgroundCss,
      }}
    >
      {/* Compact Sticky Mini-Nav Bar (isolated state so scrolling past Hero never re-renders album carousels) */}
      <ArtistStickyHeader
        sentinelRef={heroSentinelRef}
        rootRef={rootRef}
        profileName={profile.name}
        heroArt={heroArt}
        useDark={useDark}
        heroFadeBottomColor={adaptive.heroFadeBottomColor}
        accentHex={adaptive.accentHex}
        verifiedLabel={t('verifiedArtist')}
        backLabel={t('backToArtists')}
        playLabel={t('play')}
        resetKey={`${profile.name}::${seeAllCategory ? 'seeall' : 'main'}`}
        onBack={handleBack}
        onPlayAll={handlePlayAllTop}
        onStickyVisibilityChange={handleStickyVisibilityChange}
      />

      {/* ================= 1. APPLE-MUSIC-STYLE WIDESCREEN EDITORIAL HERO (1.2x) ================= */}
      <div
        ref={heroWrapRef}
        data-testid="artist-hero-banner"
        data-wide-hero={isHeroWide ? 'true' : 'false'}
        className="relative z-20 -mx-4 sm:-mx-6 lg:-mx-10 mt-0 h-[93vh] min-h-[696px] sm:h-[103vh] lg:h-[110vh] xl:h-[115vh] max-h-[1224px] flex flex-col justify-between overflow-hidden"
        style={{ backgroundColor: adaptive.heroFadeBottomColor }}
      >
        {/* Clipped Background Media & Gradient Scrims */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {/* Static ambient backdrop kept OUTSIDE heroMediaRef so scrolling never re-composites a CSS blur layer */}
          {!isHeroWide && (
            <div className="absolute inset-0 overflow-hidden opacity-45" aria-hidden="true">
              <ArtworkImage
                src={heroArt}
                alt=""
                priority
                className="h-full w-full scale-110 blur-xl brightness-75 saturate-110"
                iconSize={56}
              />
            </div>
          )}

          <div
            ref={heroMediaRef}
            className="absolute -top-8 -bottom-4 inset-x-0 will-change-[transform,opacity]"
            style={{ transformOrigin: 'center 25%' }}
          >
            {isHeroWide ? (
              /* True Widescreen Editorial Banner */
              <ArtworkImage
                src={heroArt}
                alt={profile.name}
                priority
                onDimensions={handleHeroDimensions}
                className="h-full w-full object-cover object-[50%_26%]"
                iconSize={64}
              />
            ) : (
              /* Graceful Square/Portrait Fallback */
              <>
                <div className="absolute inset-0 sm:hidden">
                  <ArtworkImage
                    src={heroArt}
                    alt={profile.name}
                    priority
                    onDimensions={handleHeroDimensions}
                    className="h-full w-full object-cover object-[50%_26%]"
                    iconSize={56}
                  />
                </div>

                <div className="hidden sm:flex absolute inset-0 items-center justify-center pt-2 pb-12">
                  <div
                    className="relative h-full max-h-full aspect-square max-w-[min(88vw,760px)] overflow-hidden"
                    style={{
                      WebkitMaskImage:
                        'radial-gradient(ellipse 78% 84% at 50% 42%, #000 56%, rgba(0,0,0,0.68) 78%, transparent 99%)',
                      maskImage:
                        'radial-gradient(ellipse 78% 84% at 50% 42%, #000 56%, rgba(0,0,0,0.68) 78%, transparent 99%)',
                    }}
                  >
                    <ArtworkImage
                      src={heroArt}
                      alt={profile.name}
                      fit="contain"
                      priority
                      onDimensions={handleHeroDimensions}
                      className="h-full w-full object-top"
                      iconSize={64}
                    />
                  </div>
                </div>
              </>
            )}

            {/* Optional Artist Motion Video Loop (locked inside heroMediaRef so it never tears out of sync with artwork on scroll) */}
            {isMotionLoopActive && (
              <video
                ref={motionVideoRef}
                key={motionVideoUrl}
                src={motionVideoUrl}
                autoPlay
                muted
                loop
                playsInline
                preload="metadata"
                onCanPlay={() => setMotionVideoReady(true)}
                onPlaying={() => setMotionVideoReady(true)}
                onError={() => {
                  setMotionVideoError(true);
                  setMotionVideoReady(false);
                }}
                className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ${
                  motionVideoReady ? 'opacity-100' : 'opacity-0'
                }`}
                aria-hidden="true"
              />
            )}
          </div>

          {/* Subtle Top Legibility Scrim + Seamless Bottom Melt into Page Canvas */}
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              backgroundImage: 'linear-gradient(180deg, rgba(0,0,0,0.48) 0%, transparent 26%)',
            }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              backgroundImage: useDark
                ? `linear-gradient(to top, ${adaptive.heroFadeBottomColor} 0%, rgba(0, 0, 0, 0.76) 24%, rgba(0, 0, 0, 0.28) 48%, transparent 78%)`
                : 'linear-gradient(to top, #f5f6f8 0%, rgba(245, 246, 248, 0.90) 22%, rgba(245, 246, 248, 0.28) 48%, transparent 78%)',
            }}
          />
        </div>

        {/* Top Navigation Back Button, Artist Motion Toggle & Per-Artist Visual Settings inside Hero (Frontmost Layer) */}
        <div className="relative z-40 flex items-center justify-between gap-2 px-4 sm:px-6 lg:px-10 pt-5 sm:pt-6">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex h-10 sm:h-11 items-center gap-2 rounded-full bg-black/45 backdrop-blur-md border border-white/15 px-4 text-xs sm:text-sm font-medium text-white/95 hover:bg-black/65 transition-colors shadow-sm"
          >
            <ArrowLeft size={16} />
            <span>{t('backToArtists')}</span>
          </button>

          <div className="relative flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
            {(hasMotionVideo || Boolean(defaultMotionVideoUrl) || Boolean(visualPref)) && (
              <button
                type="button"
                onClick={() => {
                  if (isVisualLockedOrOff) {
                    setVisualMenuOpen((v) => !v);
                    return;
                  }
                  if (!isPowerSaving) setMotionEnabled((v) => !v);
                }}
                disabled={!isVisualLockedOrOff && isPowerSaving}
                aria-pressed={isMotionLoopActive}
                title={
                  visualPref?.mode === 'locked_photo'
                    ? lang === 'en'
                      ? 'Artist locked to static cover photo'
                      : 'ล็อกภาพนิ่งสำหรับศิลปินนี้'
                    : visualPref?.mode === 'off'
                    ? lang === 'en'
                      ? 'Artist video disabled'
                      : 'ปิดวิดีโอสำหรับศิลปินนี้'
                    : isPowerSaving
                    ? lang === 'en'
                      ? 'Motion loop paused automatically in Power Saving mode'
                      : 'สลับเป็นภาพนิ่งอัตโนมัติในโหมดประหยัดพลังงาน'
                    : isMotionLoopActive
                    ? lang === 'en'
                      ? 'Turn off Artist Motion loop'
                      : 'ปิดวิดีทัศน์เคลื่อนไหว'
                    : lang === 'en'
                    ? 'Turn on Artist Motion loop'
                    : 'เปิดวิดีทัศน์เคลื่อนไหว'
                }
                className={`inline-flex h-10 items-center gap-2 rounded-full backdrop-blur-md border px-3.5 text-xs font-semibold transition-all shadow-sm ${
                  !isVisualLockedOrOff && isPowerSaving
                    ? 'bg-black/40 border-white/10 text-white/55 cursor-not-allowed'
                    : isMotionLoopActive
                    ? 'bg-black/55 border-white/25 text-white hover:bg-black/75'
                    : 'bg-black/40 border-white/15 text-white/75 hover:bg-black/60 hover:text-white'
                }`}
              >
                {visualPref?.mode === 'locked_photo' ? (
                  <ImageIcon size={14} className="text-amber-300" />
                ) : isMotionLoopActive ? (
                  <Film size={14} className="text-rose-400" />
                ) : (
                  <VideoOff size={14} />
                )}
                <span>
                  {visualPref?.mode === 'locked_photo'
                    ? lang === 'en'
                      ? 'Locked Photo'
                      : 'ล็อกภาพนิ่ง'
                    : visualPref?.mode === 'off'
                    ? lang === 'en'
                      ? 'Video Off'
                      : 'ปิดวิดีโอ'
                    : isPowerSaving
                    ? lang === 'en'
                      ? 'Power Saver'
                      : 'ภาพนิ่ง (ประหยัดไฟ)'
                    : isMotionLoopActive
                    ? lang === 'en'
                      ? 'Motion On'
                      : 'วิดีทัศน์: เปิด'
                    : lang === 'en'
                    ? 'Motion Off'
                    : 'วิดีทัศน์: ปิด'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setVisualMenuOpen((v) => !v)}
              aria-label={lang === 'en' ? 'Customize artist visual' : 'ปรับแต่งภาพ/วิดีโอศิลปิน'}
              aria-expanded={visualMenuOpen}
              title={lang === 'en' ? 'Customize artist visual' : 'ปรับแต่งภาพ/วิดีโอศิลปิน'}
              data-testid="artist-visual-settings-btn"
              className={`flex h-10 w-10 items-center justify-center rounded-full backdrop-blur-md border transition-all shadow-sm ${
                visualPref && visualPref.mode !== 'auto'
                  ? 'bg-rose-500/80 border-rose-300/60 text-white'
                  : 'bg-black/45 border-white/15 text-white/85 hover:bg-black/65 hover:text-white'
              }`}
            >
              <SlidersHorizontal size={15} />
            </button>

            {visualMenuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                data-testid="artist-visual-popover"
                className="animate-popover-in absolute right-0 top-12 z-50 w-72 sm:w-80 overflow-hidden rounded-2xl bg-[#16161e]/96 backdrop-blur-xl border border-white/15 p-3 shadow-2xl text-left text-white space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 px-1">
                  <p className="text-xs font-bold tracking-tight text-white">
                    {lang === 'en' ? `Visual for ${profile.name}` : `ภาพและวิดีโอของ ${profile.name}`}
                  </p>
                  <span className="text-[10px] font-medium text-white/50">
                    {lang === 'en' ? 'Saved per artist' : 'บันทึกเฉพาะศิลปิน'}
                  </span>
                </div>

                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => applyArtistVisualPreference({ mode: 'auto' })}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
                      !visualPref || visualPref.mode === 'auto'
                        ? 'bg-white/15 text-white font-semibold'
                        : 'text-white/80 hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Film size={14} className="text-rose-400" />
                      <span>{lang === 'en' ? 'Auto (Artist Default)' : 'อัตโนมัติ (ตามค่าเริ่มต้น)'}</span>
                    </span>
                    {(!visualPref || visualPref.mode === 'auto') && <Check size={13} className="text-rose-400" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => applyArtistVisualPreference({ mode: 'locked_photo' })}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
                      visualPref?.mode === 'locked_photo'
                        ? 'bg-white/15 text-white font-semibold'
                        : 'text-white/80 hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <ImageIcon size={14} className="text-amber-300" />
                      <span>{lang === 'en' ? 'Lock Static Photo' : 'ล็อกภาพนิ่งศิลปิน'}</span>
                    </span>
                    {visualPref?.mode === 'locked_photo' && <Check size={13} className="text-rose-400" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => applyArtistVisualPreference({ mode: 'off' })}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
                      visualPref?.mode === 'off'
                        ? 'bg-white/15 text-white font-semibold'
                        : 'text-white/80 hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <VideoOff size={14} className="text-white/70" />
                      <span>{lang === 'en' ? 'Disable Video for Artist' : 'ปิดวิดีโอสำหรับศิลปินนี้'}</span>
                    </span>
                    {visualPref?.mode === 'off' && <Check size={13} className="text-rose-400" />}
                  </button>
                </div>

                {availableVideoClips.length > 0 && (
                  <div className="pt-2 border-t border-white/10 space-y-1.5">
                    <p className="px-1 text-[11px] font-semibold text-white/60">
                      {lang === 'en' ? 'Choose Another Clip' : 'เลือกใช้คลิปวิดีโออื่น'}
                    </p>
                    <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                      {availableVideoClips.map((clip) => {
                        const isSelected =
                          visualPref?.mode === 'custom_video' && visualPref.videoUrl === clip.url;
                        return (
                          <button
                            key={clip.id}
                            type="button"
                            onClick={() =>
                              applyArtistVisualPreference({
                                mode: 'custom_video',
                                videoUrl: clip.url,
                                videoTitle: clip.title,
                              })
                            }
                            className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                              isSelected
                                ? 'bg-rose-500/25 border border-rose-400/50 text-white font-semibold'
                                : 'text-white/80 hover:bg-white/10 border border-transparent'
                            }`}
                          >
                            <span className="truncate">
                              {clip.title}
                              {clip.year ? ` (${clip.year})` : ''}
                            </span>
                            {isSelected && <Check size={13} className="shrink-0 text-rose-400" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = customVideoInput.trim();
                    if (!/^https?:\/\//i.test(trimmed)) return;
                    applyArtistVisualPreference({
                      mode: 'custom_video',
                      videoUrl: trimmed,
                      videoTitle: 'Custom Video',
                    });
                  }}
                  className="pt-2 border-t border-white/10 space-y-1.5"
                >
                  <p className="px-1 text-[11px] font-semibold text-white/60">
                    {lang === 'en' ? 'Custom Video URL (MP4 / M4V)' : 'ลิงก์วิดีโอเอง (MP4 / M4V)'}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="url"
                      value={customVideoInput}
                      onChange={(e) => setCustomVideoInput(e.target.value)}
                      placeholder="https://..."
                      className="h-8 min-w-0 flex-1 rounded-xl bg-white/[0.08] border border-white/15 px-2.5 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-rose-400"
                    />
                    <button
                      type="submit"
                      className="h-8 shrink-0 rounded-xl bg-rose-500 px-3 text-xs font-semibold text-white hover:bg-rose-600 transition-colors"
                    >
                      {lang === 'en' ? 'Use' : 'ใช้'}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>

        {/* Frontmost Signature Artist Title + Verified Checkmark + Centered Controls (z-40) */}
        <div
          ref={heroTextRef}
          className="relative z-40 mt-auto px-4 sm:px-8 lg:px-12 pb-6 sm:pb-10 will-change-[opacity]"
        >
          <div className="mx-auto flex max-w-4xl flex-col items-center text-center">
            <div className="inline-flex max-w-full items-center justify-center gap-2.5 sm:gap-3">
              <h1
                data-testid="artist-hero-title"
                data-font-preset={artistTypography.id}
                className={`text-4xl sm:text-6xl lg:text-[70px] xl:text-[76px] max-w-full line-clamp-2 ${
                  useDark ? 'text-white' : 'text-zinc-900'
                }`}
                style={{
                  fontFamily: artistTypography.fontFamily,
                  fontWeight: artistTypography.fontWeight,
                  letterSpacing: artistTypography.letterSpacing,
                  textTransform: artistTypography.textTransform,
                  fontStyle: artistTypography.fontStyle,
                  lineHeight: artistTypography.lineHeight,
                  textShadow: useDark ? '0 4px 28px rgba(0, 0, 0, 0.62)' : 'none',
                  textWrap: 'balance',
                }}
              >
                {profile.name}
              </h1>
              <VerifiedBadge size={24} title={t('verifiedArtist')} className="shrink-0 drop-shadow-sm" />
            </div>

            {/* Centered Hero Controls: [ (i) Info ]  [ ▶ Play ]  [ ★ Star / Favorite ]  [ ⋯ More ] */}
            <div className="relative mt-4 sm:mt-5 flex items-center justify-center gap-3 sm:gap-3.5">
              <button
                type="button"
                onClick={() => setInfoModalOpen(true)}
                aria-label={lang === 'en' ? `About ${profile.name}` : `ข้อมูลศิลปิน ${profile.name}`}
                title={lang === 'en' ? `About ${profile.name}` : `เกี่ยวกับ ${profile.name}`}
                data-testid="artist-info-btn"
                className={`flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full backdrop-blur-md border transition-all active:scale-95 shadow-sm ${
                  useDark
                    ? 'bg-white/15 hover:bg-white/25 border-white/20 text-white'
                    : 'bg-zinc-900/10 hover:bg-zinc-900/18 border-zinc-900/15 text-zinc-900'
                }`}
              >
                <Info size={18} />
              </button>

              <button
                type="button"
                onClick={handlePlayAllTop}
                aria-label={artistIsCurrentlyPlaying ? 'Playing' : `${t('play')} ${profile.name}`}
                data-testid="artist-hero-play-btn"
                className={`flex h-14 w-14 sm:h-[60px] sm:w-[60px] items-center justify-center rounded-full backdrop-blur-md border transition-all active:scale-95 shadow-xl ${
                  artistIsCurrentlyPlaying
                    ? 'bg-rose-500 border-rose-400 text-white shadow-rose-500/35'
                    : useDark
                    ? 'bg-white/90 hover:bg-white border-white/40 text-zinc-950'
                    : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-900 text-white'
                }`}
              >
                {artistIsCurrentlyPlaying ? (
                  <Pause size={24} className="fill-current" />
                ) : (
                  <Play size={24} className="fill-current translate-x-[1.5px]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setIsArtistFav((v) => !v)}
                aria-label={lang === 'en' ? `Favorite ${profile.name}` : `ชื่นชอบ ${profile.name}`}
                title={lang === 'en' ? 'Favorite artist' : 'ชื่นชอบศิลปิน'}
                className={`flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full backdrop-blur-md border transition-all active:scale-95 shadow-sm ${
                  isArtistFav
                    ? 'bg-rose-500/90 border-rose-400 text-white shadow-rose-500/30'
                    : useDark
                    ? 'bg-white/15 hover:bg-white/25 border-white/20 text-white'
                    : 'bg-zinc-900/10 hover:bg-zinc-900/18 border-zinc-900/15 text-zinc-900'
                }`}
              >
                <Star size={17} className={isArtistFav ? 'fill-current' : ''} />
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setHeroMenuOpen((v) => !v);
                  }}
                  aria-label="More options"
                  aria-expanded={heroMenuOpen}
                  className={`flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full backdrop-blur-md border transition-all active:scale-95 shadow-sm ${
                    useDark
                      ? 'bg-white/15 hover:bg-white/25 border-white/20 text-white'
                      : 'bg-zinc-900/10 hover:bg-zinc-900/18 border-zinc-900/15 text-zinc-900'
                  }`}
                >
                  <MoreHorizontal size={18} />
                </button>

                {heroMenuOpen && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="animate-popover-in absolute right-0 bottom-13 z-50 w-52 overflow-hidden rounded-2xl bg-white/95 dark:bg-[#181820]/95 backdrop-blur-xl border border-zinc-200 dark:border-white/12 p-1.5 shadow-2xl text-left"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setHeroMenuOpen(false);
                        handlePlayAllTop();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs sm:text-sm font-medium text-zinc-900 dark:text-white hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
                    >
                      <Play size={15} />
                      <span>{lang === 'en' ? 'Play Top Songs' : 'เล่นเพลงยอดนิยมทั้งหมด'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setHeroMenuOpen(false);
                        handleShuffleArtist();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs sm:text-sm font-medium text-zinc-900 dark:text-white hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
                    >
                      <Shuffle size={15} />
                      <span>{lang === 'en' ? 'Shuffle Artist' : 'สุ่มเล่นเพลงศิลปิน'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setHeroMenuOpen(false);
                        setIsArtistFav((v) => !v);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs sm:text-sm font-medium text-zinc-900 dark:text-white hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
                    >
                      <Star size={15} className={isArtistFav ? 'fill-current text-rose-500' : ''} />
                      <span>
                        {isArtistFav
                          ? lang === 'en'
                            ? 'Remove Favorite'
                            : 'เลิกชื่นชอบศิลปิน'
                          : lang === 'en'
                          ? 'Favorite Artist'
                          : 'ชื่นชอบศิลปินนี้'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setHeroMenuOpen(false);
                        safeTracks.slice(0, 8).forEach((tItem) => onAddToQueue(tItem));
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs sm:text-sm font-medium text-zinc-900 dark:text-white hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
                    >
                      <ListPlus size={15} />
                      <span>{lang === 'en' ? 'Add Hits to Queue' : 'เพิ่มเพลงฮิตเข้าคิว'}</span>
                    </button>
                    {featuredRelease && (
                      <button
                        type="button"
                        onClick={() => {
                          setHeroMenuOpen(false);
                          onOpenAlbum(featuredRelease);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs sm:text-sm font-medium text-zinc-900 dark:text-white hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
                      >
                        <Disc3 size={15} />
                        <span>{lang === 'en' ? 'Open Latest Album' : 'เปิดอัลบั้มล่าสุด'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setHeroMenuOpen(false);
                        setVisualMenuOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs sm:text-sm font-medium text-zinc-900 dark:text-white hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
                    >
                      <SlidersHorizontal size={15} />
                      <span>{lang === 'en' ? 'Artist Visual Settings' : 'กำหนดภาพ/วิดีโอศิลปิน'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Artist Bio & Info Modal (portaled to document.body) */}
      {infoModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={lang === 'en' ? `About ${profile.name}` : `ข้อมูลของ ${profile.name}`}
            data-testid="artist-info-modal"
            onClick={() => setInfoModalOpen(false)}
            className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 backdrop-blur-md p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="animate-popover-in relative w-full max-w-lg overflow-hidden rounded-3xl border border-white/15 bg-[#121218]/95 p-6 text-white shadow-2xl"
            >
              <button
                type="button"
                onClick={() => setInfoModalOpen(false)}
                aria-label={lang === 'en' ? 'Close artist info' : 'ปิดหน้าต่างข้อมูลศิลปิน'}
                className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20 hover:text-white transition-colors"
              >
                <X size={18} />
              </button>

              <div className="flex items-center gap-4 pr-10">
                <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-black/40">
                  <ArtworkImage src={profile.artwork} alt={profile.name} className="h-full w-full" iconSize={28} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="truncate font-display text-xl font-bold text-white">{profile.name}</h2>
                    <VerifiedBadge size={18} title={t('verifiedArtist')} />
                  </div>
                  <p className="mt-0.5 text-xs font-medium text-white/65">
                    {[
                      profile?.genre,
                      safeAlbums.length > 0
                        ? lang === 'en'
                          ? `${safeAlbums.length} albums`
                          : `${safeAlbums.length} อัลบั้ม`
                        : '',
                      safeTracks.length > 0
                        ? lang === 'en'
                          ? `${safeTracks.length} top songs`
                          : `${safeTracks.length} เพลงเด่น`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
              </div>

              <div className="mt-5 max-h-[50vh] overflow-y-auto pr-1 text-sm leading-relaxed text-white/85">
                {displayBio}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* 1px Sentinel at end of Hero to trigger Sticky Bar cleanly */}
      <div ref={heroSentinelRef} aria-hidden="true" className="h-px w-full" />

      {/* ================= MAIN CONTENT SECTIONS (GPU-friendly gradient canvas without full-page scroll blur) ================= */}
      <div
        className="relative z-20 mt-0 px-4 sm:px-6 lg:px-10 pt-8 sm:pt-12 pb-4 space-y-10 sm:space-y-12 rounded-t-[36px] sm:rounded-t-[44px] border-t border-white/15 shadow-[0_-20px_50px_rgba(0,0,0,0.45)]"
        style={{
          background: useDark
            ? 'linear-gradient(180deg, rgba(12, 12, 16, 0.88) 0%, rgba(12, 12, 16, 0.97) 14%, rgba(9, 9, 12, 1) 100%)'
            : 'linear-gradient(180deg, rgba(245, 246, 248, 0.92) 0%, rgba(245, 246, 248, 0.98) 14%, rgba(245, 246, 248, 1) 100%)',
        }}
      >
        {/* 2. TOP GRID: FEATURED ALBUM (LEFT) + TOP SONGS > (RIGHT) */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-8 items-start">
          {/* Left: Featured Album */}
          {featuredRelease && (
            <div className="lg:col-span-5 xl:col-span-4 space-y-3.5">
              <h2 className={`font-display text-lg sm:text-xl font-bold tracking-tight ${useDark ? 'text-white' : 'text-zinc-900'}`}>
                {lang === 'en' ? 'Latest Release' : 'ผลงานล่าสุดแนะนำ'}
              </h2>

              <div
                className="rounded-2xl border p-4 flex flex-col sm:flex-row lg:flex-row gap-4 items-start shadow-sm"
                style={{
                  backgroundColor: adaptive.surfaceCardBg,
                  borderColor: adaptive.surfaceCardBorder,
                }}
              >
                <div className="group relative h-36 w-36 sm:h-36 sm:w-36 shrink-0 overflow-hidden rounded-xl bg-black/25 shadow-md">
                  <button
                    type="button"
                    onClick={() => onOpenAlbum(featuredRelease)}
                    className="h-full w-full block focus:outline-none"
                    aria-label={lang === 'en' ? `Open ${featuredRelease.title}` : `เปิด ${featuredRelease.title}`}
                  >
                    <ArtworkImage
                      src={featuredRelease.artwork}
                      alt={featuredRelease.title}
                      priority
                      className="h-full w-full"
                      iconSize={36}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickPlayRelease(featuredRelease)}
                    aria-label={lang === 'en' ? `Play ${featuredRelease.title}` : `เล่น ${featuredRelease.title}`}
                    className="absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-black/75 border border-white/15 text-white hover:bg-rose-500 transition-colors active:scale-95"
                  >
                    <Play size={15} className="fill-current translate-x-[1px]" />
                  </button>
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium font-mono-tabular" style={{ color: adaptive.accentHex }}>
                    {[featuredRelease.year, getReleaseTypeText(featuredRelease.category)]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenAlbum(featuredRelease)}
                    className="mt-1 flex items-center gap-1.5 w-full text-left focus:outline-none"
                  >
                    <h3
                      className={`font-display text-base sm:text-lg font-bold transition-colors line-clamp-2 ${
                        useDark ? 'text-white hover:text-rose-300' : 'text-zinc-900 hover:text-rose-500'
                      }`}
                    >
                      {featuredRelease.title}
                    </h3>
                    {featuredRelease.tracks?.some((tr) => tr.explicit) && (
                      <ExplicitBadge variant={useDark ? 'on-dark' : 'auto'} />
                    )}
                  </button>
                  {featuredRelease.description && (
                    <p className={`mt-1.5 text-xs leading-relaxed line-clamp-3 ${useDark ? 'text-white/70' : 'text-zinc-600'}`}>
                      {featuredRelease.description}
                    </p>
                  )}

                  <div className="mt-3.5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleQuickPlayRelease(featuredRelease)}
                      aria-label={lang === 'en' ? `Play ${featuredRelease.title}` : `เพิ่มและเล่น ${featuredRelease.title}`}
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                        useDark
                          ? 'bg-white/14 text-white hover:bg-white/24'
                          : 'bg-zinc-900 text-white hover:bg-zinc-800'
                      }`}
                      title={lang === 'en' ? 'Play album' : 'เล่นอัลบั้ม'}
                    >
                      <Plus size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenAlbum(featuredRelease)}
                      className={`inline-flex h-8 items-center rounded-full px-3 text-xs font-medium transition-colors ${
                        useDark
                          ? 'text-white/75 hover:bg-white/[0.1] hover:text-white'
                          : 'text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900'
                      }`}
                    >
                      {lang === 'en' ? 'View Tracklist' : 'ดูรายชื่อเพลง'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Right: Top Songs Multi-Column Grid */}
          <div className={featuredRelease ? 'lg:col-span-7 xl:col-span-8 space-y-3.5' : 'lg:col-span-12 space-y-3.5'}>
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => safeTracks.length > 8 && setShowAllTopSongs((v) => !v)}
                className="group inline-flex items-center gap-1 text-left focus:outline-none"
              >
                <h2 className={`font-display text-lg sm:text-xl font-bold tracking-tight ${useDark ? 'text-white' : 'text-zinc-900'}`}>
                  {lang === 'en' ? 'Top Songs' : 'เพลงยอดนิยม'}
                </h2>
                <ChevronRight
                  size={18}
                  className={`transition-transform group-hover:translate-x-0.5 ${
                    useDark ? 'text-white/60' : 'text-zinc-500'
                  }`}
                />
              </button>
              {safeTracks.length > 8 && (
                <button
                  type="button"
                  onClick={() => setShowAllTopSongs((v) => !v)}
                  className={`inline-flex h-8 items-center rounded-full px-3 text-xs font-semibold transition-colors ${
                    useDark
                      ? 'text-white/70 hover:bg-white/[0.1] hover:text-white'
                      : 'text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900'
                  }`}
                >
                  {showAllTopSongs
                    ? lang === 'en'
                      ? 'Show Less'
                      : 'แสดงน้อยลง'
                    : lang === 'en'
                    ? `See All (${safeTracks.length})`
                    : `ดูทั้งหมด (${safeTracks.length})`}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-1">
              {displayedTopSongs.map((track) => {
                const matchedAlbum = albumYearByTitle.get((track.album || '').toLowerCase());
                const subtitle = [track.album, matchedAlbum?.year].filter(Boolean).join(' · ');
                return (
                  <ArtistTopSongRow
                    key={track.id}
                    track={track}
                    tracksContext={safeTracks}
                    subtitle={subtitle}
                    matchedAlbum={matchedAlbum}
                    isCurrent={currentTrackId === track.id}
                    isPlaying={isPlaying}
                    fav={isFavorite(track.id)}
                    off={isOffline(track.id)}
                    isDownloading={downloadingIds.has(track.id)}
                    menuOpen={activeSongMenuId === track.id}
                    useDark={useDark}
                    batterySaver={batterySaver}
                    lang={lang}
                    longPressHandlers={getTrackLongPressHandlers(track)}
                    onPlayTrack={onPlayTrack}
                    onAddToQueue={onAddToQueue}
                    onToggleFavorite={onToggleFavorite}
                    onToggleOffline={onToggleOffline}
                    onOpenAlbum={onOpenAlbum}
                    onOpenTrackMenu={onOpenTrackMenu}
                    onToggleSongMenu={setActiveSongMenuId}
                  />
                );
              })}
            </div>
          </div>
        </section>

        {/* 3. ALBUMS CAROUSEL */}
        {safeAlbums.length > 0 && (
          <AlbumCarouselSection
            title={lang === 'en' ? 'Albums' : 'อัลบั้ม'}
            items={safeAlbums}
            batterySaver={batterySaver}
            revealKey={`artist:${profile?.name}:albums`}
            useDarkSurface={useDark}
            lang={lang}
            onOpenAlbum={onOpenAlbum}
            onQuickPlay={handleQuickPlayRelease}
            onSeeAllCategory={openSeeAllCategory}
          />
        )}

        {/* 4. SINGLES & EPs CAROUSEL */}
        {profile.singlesAndEps && profile.singlesAndEps.length > 0 && (
          <AlbumCarouselSection
            title={lang === 'en' ? 'Singles & EPs' : 'ซิงเกิลและ EP'}
            items={profile.singlesAndEps}
            batterySaver={batterySaver}
            revealKey={`artist:${profile.name}:singles`}
            useDarkSurface={useDark}
            lang={lang}
            onOpenAlbum={onOpenAlbum}
            onQuickPlay={handleQuickPlayRelease}
            onSeeAllCategory={openSeeAllCategory}
          />
        )}

        {/* 5. MUSIC VIDEOS CAROUSEL (16:9 WIDESCREEN) */}
        {profile.musicVideos && profile.musicVideos.length > 0 && (
          <CarouselRow
            title={lang === 'en' ? 'Music Videos' : 'มิวสิกวิดีโอ'}
            count={profile.musicVideos.length}
            batterySaver={batterySaver}
            revealKey={`artist:${profile.name}:mvs`}
            useDarkSurface={useDark}
            lang={lang}
            onSeeAll={() =>
              openSeeAllCategory({
                kind: 'videos',
                title: lang === 'en' ? 'Music Videos' : 'มิวสิกวิดีโอ',
                items: profile.musicVideos!,
              })
            }
          >
            {profile.musicVideos.map((mv) => (
              <button
                key={mv.id}
                type="button"
                onClick={() => onOpenVideo(mv)}
                className="group w-[248px] sm:w-[280px] lg:w-[308px] shrink-0 snap-start text-left focus:outline-none"
              >
                <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-black/25 border border-white/10 group-hover:border-white/25 transition-colors">
                  <ArtworkImage src={mv.artwork} alt={mv.title} className="h-full w-full" iconSize={34} />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                  <div className="absolute bottom-2.5 left-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-black/70 border border-white/25 text-white group-hover:bg-rose-500 transition-colors">
                    <Play size={14} className="fill-current translate-x-[1px]" />
                  </div>
                  {mv.duration && (
                    <span className="absolute bottom-2.5 right-2.5 rounded-md bg-black/70 px-2 py-0.5 text-[11px] font-mono-tabular text-white/90">
                      {formatDuration(mv.duration)}
                    </span>
                  )}
                </div>
                <p className={`mt-2 truncate text-[13px] sm:text-sm font-semibold transition-colors ${useDark ? 'text-white/95 group-hover:text-rose-300' : 'text-zinc-900 group-hover:text-rose-500'}`}>
                  {mv.title}
                </p>
                <p className={`mt-0.5 truncate text-xs font-mono-tabular ${useDark ? 'text-white/55' : 'text-zinc-500'}`}>
                  {[mv.year, mv.artist].filter(Boolean).join(' · ')}
                </p>
              </button>
            ))}
          </CarouselRow>
        )}

        {/* 6. ARTIST PLAYLISTS */}
        {profile.artistPlaylists && profile.artistPlaylists.length > 0 && (
          <CarouselRow
            title={lang === 'en' ? 'Artist Playlists' : 'เพลย์ลิสต์ศิลปิน'}
            count={profile.artistPlaylists.length}
            batterySaver={batterySaver}
            revealKey={`artist:${profile.name}:playlists`}
            useDarkSurface={useDark}
            lang={lang}
            onSeeAll={() =>
              openSeeAllCategory({
                kind: 'playlists',
                title: lang === 'en' ? 'Artist Playlists' : 'เพลย์ลิสต์ศิลปิน',
                items: profile.artistPlaylists!,
              })
            }
          >
            {profile.artistPlaylists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => pl.tracks.length > 0 && onPlayTrack(pl.tracks[0], pl.tracks)}
                className="group w-[152px] sm:w-[176px] lg:w-[192px] shrink-0 snap-start text-left focus:outline-none"
              >
                <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-black/25 border border-white/10 group-hover:border-white/25 transition-colors">
                  <ArtworkImage src={pl.artwork} alt={pl.title} className="h-full w-full" iconSize={32} />
                  <div className="absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-black/75 border border-white/15 text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100 group-hover:bg-rose-500 transition-all">
                    <Play size={15} className="fill-current translate-x-[1px]" />
                  </div>
                </div>
                <p className={`mt-2 truncate text-[13px] sm:text-sm font-semibold transition-colors ${useDark ? 'text-white/95 group-hover:text-rose-300' : 'text-zinc-900 group-hover:text-rose-500'}`}>
                  {pl.title}
                </p>
                <p className={`mt-0.5 line-clamp-1 text-xs ${useDark ? 'text-white/55' : 'text-zinc-500'}`}>{pl.subtitle}</p>
              </button>
            ))}
          </CarouselRow>
        )}

        {/* 7. LIVE ALBUMS */}
        {profile.liveAlbums && profile.liveAlbums.length > 0 && (
          <AlbumCarouselSection
            title={lang === 'en' ? 'Live Albums' : 'อัลบั้มบันทึกการแสดงสด'}
            items={profile.liveAlbums}
            batterySaver={batterySaver}
            revealKey={`artist:${profile.name}:live`}
            useDarkSurface={useDark}
            lang={lang}
            onOpenAlbum={onOpenAlbum}
            onQuickPlay={handleQuickPlayRelease}
            onSeeAllCategory={openSeeAllCategory}
          />
        )}

        {/* 8. COMPILATIONS */}
        {profile.compilations && profile.compilations.length > 0 && (
          <AlbumCarouselSection
            title={lang === 'en' ? 'Compilations' : 'อัลบั้มรวมฮิต'}
            items={profile.compilations}
            batterySaver={batterySaver}
            revealKey={`artist:${profile.name}:compilations`}
            useDarkSurface={useDark}
            lang={lang}
            onOpenAlbum={onOpenAlbum}
            onQuickPlay={handleQuickPlayRelease}
            onSeeAllCategory={openSeeAllCategory}
          />
        )}

        {/* 9. APPEARS ON */}
        {profile.appearsOn && profile.appearsOn.length > 0 && (
          <AlbumCarouselSection
            title={lang === 'en' ? 'Appears On' : 'ร่วมงานในอัลบั้ม'}
            items={profile.appearsOn}
            batterySaver={batterySaver}
            revealKey={`artist:${profile.name}:appears`}
            useDarkSurface={useDark}
            lang={lang}
            onOpenAlbum={onOpenAlbum}
            onQuickPlay={handleQuickPlayRelease}
            onSeeAllCategory={openSeeAllCategory}
          />
        )}

        {/* 10. ARTIST BIO FOOTER */}
        {displayBio && (
          <RevealSection
            batterySaver={batterySaver}
            revealKey={`artist:${profile.name}:bio`}
            className={`pt-4 border-t ${useDark ? 'border-white/10' : 'border-zinc-200/80'}`}
          >
            <h2 className={`font-display text-lg font-bold mb-2 ${useDark ? 'text-white' : 'text-zinc-900'}`}>
              {lang === 'en' ? `About ${profile.name}` : `เกี่ยวกับ ${profile.name}`}
            </h2>
            <p className={`max-w-3xl text-sm leading-relaxed ${useDark ? 'text-white/70' : 'text-zinc-600'} ${bioExpanded ? '' : 'line-clamp-3'}`}>
              {displayBio}
            </p>
            {displayBio.length > 160 && (
              <button
                type="button"
                onClick={() => setBioExpanded((v) => !v)}
                className={`mt-1.5 text-xs font-semibold transition-colors ${useDark ? 'text-white/90 hover:text-white' : 'text-zinc-800 hover:text-zinc-950'}`}
              >
                {bioExpanded
                  ? lang === 'en'
                    ? 'Show Less'
                    : 'ย่อลง'
                  : lang === 'en'
                  ? 'Read More'
                  : 'อ่านเพิ่มเติม'}
              </button>
            )}
          </RevealSection>
        )}
      </div>
    </div>
  );
};

export const ArtistProfilePage = React.memo(ArtistProfilePageComponent);
