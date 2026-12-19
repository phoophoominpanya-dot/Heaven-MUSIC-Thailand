import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Download,
  Heart,
  ListMusic,
  Loader2,
  MessageSquareQuote,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Timer,
  Type,
  Volume2,
} from 'lucide-react';
import { useI18n } from '../i18n/useTranslation';
import type {
  ArtistSummary,
  AutoMixStyle,
  DesktopPlayerRightView,
  LyricTextSize,
  MobilePlayerSubView,
  PerformanceTier,
  RepeatMode,
  SleepTimerMode,
  TrackItem,
  UserPlaylist,
} from '../types/music';
import { AmbientBackdrop } from './AmbientBackdrop';
import { ArtworkImage } from './ArtworkImage';
import { type AnchorRect, DetailsModal } from './DetailsModal';
import { ProgressBar } from './ProgressBar';
import { QueuePanel } from './QueuePanel';
import { SlimSlider } from './SlimSlider';
import { SyncedLyrics } from './SyncedLyrics';
import { VerifiedBadge } from './VerifiedBadge';
import { ExplicitBadge } from './ExplicitBadge';
import { MarqueeText } from './MarqueeText';
import {
  isDesktopWindowEnvironment,
  subscribeDesktopWindowEnvironment,
} from '../utils/windowBridge';

const artistPortraitCache = new Map<string, string>();

interface FullPlayerModalProps {
  isOpen: boolean;
  onClose: () => void;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  queue: TrackItem[];
  currentIndex: number;
  currentTrack: TrackItem | null;
  artists?: ArtistSummary[];
  isPlaying: boolean;
  isBuffering: boolean;
  isVisible: boolean;
  duration: number;
  shuffle: boolean;
  repeat: RepeatMode;
  autoplay: boolean;
  crossfadeEnabled: boolean;
  autoMixStyle: AutoMixStyle;
  volume: number;
  batterySaver: boolean;
  performanceTier?: PerformanceTier;
  lyricSize: LyricTextSize;
  lyricNeonGlow?: boolean;
  isFavorite: boolean;
  isOffline: boolean;
  isDownloading: boolean;
  playlists: UserPlaylist[];
  sleepTimerMode?: SleepTimerMode;
  sleepRemainingSec?: number | null;
  onSelectSleepTimer?: (mode: SleepTimerMode) => void;
  onTogglePlay: () => void;
  onSeek: (s: number) => void;
  onNext: () => void;
  onPrev: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleAutoplay: () => void;
  onToggleCrossfade: () => void;
  onChangeAutoMixStyle: (style: AutoMixStyle) => void;
  onToggleBatterySaver: () => void;
  onChangeLyricSize: (size: LyricTextSize) => void;
  onVolumeChange: (v: number) => void;
  onSelectQueueIndex: (i: number) => void;
  onRemoveQueueIndex: (i: number) => void;
  onReorderQueue: (from: number, to: number) => void;
  onToggleFavorite: () => void;
  onToggleOffline: () => void;
  onAddToPlaylist: (playlistId: string, track: TrackItem) => void;
  onViewArtist: (artist: string, preferredArtwork?: string, artistId?: string) => void;
  onDetectExplicit?: (trackId: string) => void;
}

export const FullPlayerModal: React.FC<FullPlayerModalProps> = ({
  isOpen,
  onClose,
  audioRef,
  queue,
  currentIndex,
  currentTrack,
  artists = [],
  isPlaying,
  isBuffering,
  isVisible,
  duration,
  shuffle,
  repeat,
  autoplay,
  crossfadeEnabled,
  autoMixStyle,
  volume,
  batterySaver,
  performanceTier = 'high',
  lyricSize,
  lyricNeonGlow = true,
  isFavorite,
  isOffline,
  isDownloading,
  playlists,
  sleepTimerMode = 'off',
  sleepRemainingSec = null,
  onSelectSleepTimer,
  onTogglePlay,
  onSeek,
  onNext,
  onPrev,
  onToggleShuffle,
  onCycleRepeat,
  onToggleAutoplay,
  onToggleCrossfade,
  onChangeAutoMixStyle,
  onToggleBatterySaver,
  onChangeLyricSize,
  onVolumeChange,
  onSelectQueueIndex,
  onRemoveQueueIndex,
  onReorderQueue,
  onToggleFavorite,
  onToggleOffline,
  onAddToPlaylist,
  onViewArtist,
  onDetectExplicit,
}) => {
  const { t } = useI18n();
  const [mobileSubView, setMobileSubView] = useState<MobilePlayerSubView>('player');
  const [desktopRightView, setDesktopRightView] = useState<DesktopPlayerRightView>('lyrics');
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [toolsAnchorRect, setToolsAnchorRect] = useState<AnchorRect | null>(null);
  const [isLyricSizeMenuOpen, setIsLyricSizeMenuOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [isDesktopWindow, setIsDesktopWindow] = useState<boolean>(() => isDesktopWindowEnvironment());

  // Smooth open/close transition state (no instant pop/cut)
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isEntered, setIsEntered] = useState(isOpen);

  // Artist circular portrait lookup for the active artist
  const [fetchedArtistPortrait, setFetchedArtistPortrait] = useState<string>('');

  // 2-Second Auto-Hide UI state for mode-switching controls & tool buttons
  const [chromeVisible, setChromeVisible] = useState(true);
  const hideTimerRef = useRef<number | null>(null);

  // Swipe-Down Gesture state (works on both Cover view & Lyrics view)
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const swipeStartRef = useRef<{ y: number; x: number; startTime: number } | null>(null);
  const isSwipingRef = useRef(false);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    const unsubWin = subscribeDesktopWindowEnvironment(setIsDesktopWindow);
    return () => {
      mq.removeEventListener('change', sync);
      unsubWin();
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      setIsEntered(false);
      const raf = requestAnimationFrame(() => {
        requestAnimationFrame(() => setIsEntered(true));
      });
      return () => cancelAnimationFrame(raf);
    } else if (shouldRender) {
      setIsEntered(false);
      setIsDetailsOpen(false);
      setIsLyricSizeMenuOpen(false);
      const timer = window.setTimeout(() => setShouldRender(false), 240);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, shouldRender]);

  const artistName = currentTrack?.artist?.trim() || '';
  const primaryArtistName = useMemo(() => {
    if (!artistName) return '';
    return artistName.split(/,|&|feat\.|ft\.|x\s/i)[0]?.trim() || artistName;
  }, [artistName]);

  const matchedArtistObj = useMemo(() => {
    if (!primaryArtistName) return null;
    const lower = primaryArtistName.toLowerCase();
    return (
      artists.find((a) => {
        const n = a.name.trim().toLowerCase();
        return n === lower || n.includes(lower) || lower.includes(n);
      }) || null
    );
  }, [artists, primaryArtistName]);

  const matchedArtistPortrait = useMemo(() => {
    if (!primaryArtistName) return '';
    const lower = primaryArtistName.toLowerCase();
    if (matchedArtistObj?.artwork) {
      artistPortraitCache.set(lower, matchedArtistObj.artwork);
      return matchedArtistObj.artwork;
    }
    return artistPortraitCache.get(lower) || '';
  }, [matchedArtistObj, primaryArtistName]);

  useEffect(() => {
    if (!primaryArtistName || matchedArtistPortrait) {
      setFetchedArtistPortrait('');
      return;
    }
    const lower = primaryArtistName.toLowerCase();
    const cached = artistPortraitCache.get(lower);
    if (cached) {
      setFetchedArtistPortrait(cached);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/artist?name=${encodeURIComponent(primaryArtistName)}`);
        if (!res.ok) return;
        const data = await res.json();
        const art = typeof data?.artwork === 'string' ? data.artwork : '';
        if (art) {
          artistPortraitCache.set(lower, art);
          if (!cancelled) setFetchedArtistPortrait(art);
        }
      } catch {
        // fallback to track artwork
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [primaryArtistName, matchedArtistPortrait]);

  const artistAvatarSrc = matchedArtistPortrait || fetchedArtistPortrait || currentTrack?.artwork || '';

  const wakeChrome = useCallback(() => {
    setChromeVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (isPlaying && !isDetailsOpen && !isLyricSizeMenuOpen) {
      hideTimerRef.current = window.setTimeout(() => {
        setChromeVisible(false);
      }, 2200);
    }
  }, [isPlaying, isDetailsOpen, isLyricSizeMenuOpen]);

  useEffect(() => {
    if (!isOpen) return;
    wakeChrome();
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [isOpen, isPlaying, isDetailsOpen, isLyricSizeMenuOpen, mobileSubView, desktopRightView, wakeChrome]);

  const openToolsFromEvent = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setToolsAnchorRect({
      top: r.top,
      left: r.left,
      right: r.right,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
    });
    setIsDetailsOpen(true);
  };

  if (!shouldRender) return null;

  const isLyricsVisible = isDesktop ? desktopRightView === 'lyrics' : mobileSubView === 'lyrics';

  // Swipe-down handlers (avoid stealing vertical scroll inside lyrics or queue)
  const handleTouchStartSwipe = (e: React.TouchEvent) => {
    wakeChrome();
    if (e.touches.length !== 1) return;
    const targetEl = e.target as HTMLElement | null;
    const scrollHost = targetEl?.closest('[data-lyrics-scroll="true"]') as HTMLElement | null;
    if (scrollHost) {
      swipeStartRef.current = null;
      isSwipingRef.current = false;
      return;
    }
    swipeStartRef.current = {
      y: e.touches[0].clientY,
      x: e.touches[0].clientX,
      startTime: Date.now(),
    };
    isSwipingRef.current = false;
  };

  const handleTouchMoveSwipe = (e: React.TouchEvent) => {
    if (!swipeStartRef.current || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - swipeStartRef.current.y;
    const dx = Math.abs(e.touches[0].clientX - swipeStartRef.current.x);

    const targetTag = (e.target as HTMLElement | null)?.tagName;
    if (targetTag === 'INPUT') return;

    if (dy > 14 && dy > dx * 1.4) {
      isSwipingRef.current = true;
      setDragOffsetY(Math.min(260, dy));
    }
  };

  const handleTouchEndSwipe = () => {
    if (isSwipingRef.current && swipeStartRef.current) {
      const elapsed = Date.now() - swipeStartRef.current.startTime;
      const shouldDismiss = dragOffsetY > 95 || (dragOffsetY > 45 && elapsed < 260);
      if (shouldDismiss) {
        setDragOffsetY(0);
        swipeStartRef.current = null;
        isSwipingRef.current = false;
        onClose();
        return;
      }
    }
    setDragOffsetY(0);
    swipeStartRef.current = null;
    isSwipingRef.current = false;
  };

  const autoHideClass = chromeVisible
    ? 'opacity-100 transition-opacity duration-300'
    : 'opacity-0 pointer-events-none transition-opacity duration-500';

  const hasActiveTimer = sleepTimerMode !== 'off';

  const trackMetaLine = currentTrack
    ? `${currentTrack.album ? `${currentTrack.album} · ` : ''}Lossless · Spatial · ${
        crossfadeEnabled
          ? autoMixStyle === 'beatmatch'
            ? 'Beatmatch EQ'
            : 'AutoMix'
          : 'Heaven Audio'
      }`
    : '';

  const motionTransform =
    dragOffsetY > 0
      ? `translate3d(0, ${dragOffsetY}px, 0) scale(${Math.max(0.92, 1 - dragOffsetY / 1800).toFixed(4)})`
      : isEntered
      ? 'translate3d(0, 0, 0) scale(1)'
      : 'translate3d(0, 26px, 0) scale(0.95)';

  const mobileChromeClass = mobileSubView === 'player' ? 'opacity-100 transition-opacity duration-300' : autoHideClass;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Full Player"
      onMouseMove={wakeChrome}
      onPointerDownCapture={wakeChrome}
      onTouchStartCapture={wakeChrome}
      onClick={() => {
        wakeChrome();
        if (isLyricSizeMenuOpen) setIsLyricSizeMenuOpen(false);
      }}
      onTouchStart={handleTouchStartSwipe}
      onTouchMove={handleTouchMoveSwipe}
      onTouchEnd={handleTouchEndSwipe}
      className={`fixed inset-0 ${isDesktopWindow ? 'top-[34px]' : ''} z-50 flex flex-col overflow-hidden bg-[#09090c] text-white select-none`}
      style={{
        opacity: dragOffsetY > 0 ? Math.max(0.45, 1 - dragOffsetY / 420) : isEntered ? 1 : 0,
        transform: motionTransform,
        transition:
          dragOffsetY > 0
            ? 'none'
            : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      {/* Living Dynamic Ambient Backdrop */}
      <AmbientBackdrop
        artworkUrl={currentTrack?.artwork}
        batterySaver={batterySaver}
        performanceTier={performanceTier}
        isVisible={isVisible && isEntered}
        isPlaying={isPlaying}
      />

      {/* Mobile Portrait Top Bar (< md): always visible on Cover view, auto-hides when idle on Lyrics/Queue */}
      <div className={`relative z-20 flex md:hidden items-center justify-between px-4 pt-safe pb-1 ${mobileChromeClass}`}>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('back')}
          className="tactile-btn flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.08] text-white hover:bg-white/15"
        >
          <ChevronDown size={20} />
        </button>

        <div className="h-1 w-10 rounded-full bg-white/30" aria-hidden="true" />

        <div className="flex items-center gap-1.5">
          {onSelectSleepTimer && (
            <button
              type="button"
              onClick={openToolsFromEvent}
              aria-label={t('sleepTimer')}
              className={`tactile-btn flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.08] hover:bg-white/15 ${
                hasActiveTimer ? 'text-rose-300 ring-1 ring-rose-400/40' : 'text-white/85'
              }`}
            >
              <Timer size={17} />
            </button>
          )}
          <button
            type="button"
            onClick={openToolsFromEvent}
            aria-label={t('toolsTitle')}
            className="tactile-btn flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.08] text-white/85 hover:bg-white/15"
          >
            <SlidersHorizontal size={17} />
          </button>
        </div>
      </div>

      {/* Desktop / Tablet Landscape Subtle Auto-Hide Far-Left Icon Rail (md+) */}
      <aside
        aria-label={t('toolsTitle')}
        onClick={(e) => e.stopPropagation()}
        className={`hidden md:flex flex-col items-center gap-2 absolute left-3 lg:left-4 top-6 z-20 ${
          isLyricSizeMenuOpen || isDetailsOpen ? 'opacity-100' : 'opacity-50 hover:opacity-100'
        } ${autoHideClass}`}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={t('back')}
          className="tactile-btn flex h-9 w-9 items-center justify-center rounded-full text-white/75 hover:bg-white/10 hover:text-white"
        >
          <ChevronDown size={19} />
        </button>

        <nav className="relative flex flex-col items-center gap-1 rounded-full bg-white/[0.06] border border-white/[0.09] p-1">
          <button
            type="button"
            onClick={() => setDesktopRightView('lyrics')}
            aria-label="Lyrics"
            title="Lyrics"
            className={`tactile-btn flex h-9 w-9 items-center justify-center rounded-full ${
              desktopRightView === 'lyrics'
                ? 'bg-white/20 text-white'
                : 'text-white/55 hover:text-white'
            }`}
          >
            <MessageSquareQuote size={16} />
          </button>

          <button
            type="button"
            onClick={() => setDesktopRightView('queue')}
            aria-label="Mix Queue"
            title="Mix Queue"
            className={`tactile-btn flex h-9 w-9 items-center justify-center rounded-full ${
              desktopRightView === 'queue'
                ? 'bg-white/20 text-white'
                : 'text-white/55 hover:text-white'
            }`}
          >
            <ListMusic size={16} />
          </button>

          {desktopRightView === 'lyrics' && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsLyricSizeMenuOpen((v) => !v)}
                aria-label={t('lyricSize')}
                title={t('lyricSize')}
                className={`tactile-btn flex h-9 w-9 items-center justify-center rounded-full ${
                  isLyricSizeMenuOpen
                    ? 'bg-white/20 text-white'
                    : 'text-white/55 hover:text-white'
                }`}
              >
                <Type size={15} />
              </button>

              {isLyricSizeMenuOpen && (
                <div
                  role="menu"
                  aria-label={t('lyricSize')}
                  className="animate-popover-in absolute left-12 top-1/2 -translate-y-1/2 flex items-center gap-1 rounded-full border border-white/15 bg-[#16161e]/95 p-1 shadow-2xl"
                >
                  {(
                    [
                      { id: 'small', label: 'Small' },
                      { id: 'medium', label: 'Medium' },
                      { id: 'large', label: 'Large' },
                    ] as const
                  ).map((opt) => {
                    const active = lyricSize === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          onChangeLyricSize(opt.id);
                          setIsLyricSizeMenuOpen(false);
                        }}
                        className={`h-7 rounded-full px-2.5 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                          active
                            ? 'bg-white text-black'
                            : 'text-white/75 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onToggleOffline}
            aria-label={t('saveOffline')}
            title={t('saveOffline')}
            className={`tactile-btn flex h-9 w-9 items-center justify-center rounded-full ${
              isOffline ? 'text-emerald-300' : 'text-white/55 hover:text-white'
            }`}
          >
            {isDownloading ? (
              <Loader2 size={15} className="animate-spin text-white" />
            ) : isOffline ? (
              <CheckCircle2 size={16} />
            ) : (
              <Download size={16} />
            )}
          </button>

          <button
            type="button"
            onClick={openToolsFromEvent}
            aria-label={t('toolsTitle')}
            title={t('toolsTitle')}
            className={`tactile-btn flex h-9 w-9 items-center justify-center rounded-full ${
              isDetailsOpen ? 'bg-white/20 text-white' : hasActiveTimer ? 'text-rose-300' : 'text-white/55 hover:text-white'
            }`}
          >
            <SlidersHorizontal size={16} />
          </button>
        </nav>
      </aside>

      {/* Main Content */}
      <div className="relative z-10 flex-1 min-h-0 w-full max-w-[1380px] mx-auto px-4 sm:px-8 lg:px-14 pb-safe">
        {/* ================= DESKTOP & TABLET LANDSCAPE (md+) ================= */}
        <div className="hidden md:grid h-full grid-cols-12 items-center gap-10 lg:gap-16 xl:gap-20 py-4 pl-8 lg:pl-12">
          {/* Left Column: Living Animated Artwork, Track Meta + Artist Avatar + Verified Badge, Transport */}
          <section className="col-span-5 flex h-full flex-col items-center justify-center">
            <div className="flex w-full max-w-[350px] lg:max-w-[390px] xl:max-w-[415px] flex-col items-center">
              <div
                className="album-art-frame relative aspect-square w-full overflow-hidden rounded-2xl border border-white/[0.18] shadow-[0_26px_62px_-12px_rgba(0,0,0,0.8)]"
                style={{
                  transform: isPlaying
                    ? 'translate3d(0, 0, 0) scale(1)'
                    : 'translate3d(0, 0, 0) scale(0.93)',
                }}
              >
                <div className={`h-full w-full ${isPlaying && !batterySaver ? 'animate-album-sway' : ''}`}>
                  <ArtworkImage
                    src={currentTrack?.artwork}
                    alt={currentTrack?.title || 'Album Artwork'}
                    className="h-full w-full"
                    iconSize={64}
                  />
                </div>
                {/* Soft subtle glass light glint when active */}
                {isPlaying && !batterySaver && (
                  <div
                    aria-hidden="true"
                    className="animate-sheen-glide pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/12 to-transparent"
                  />
                )}
              </div>

              <div className="mt-5 relative z-10 flex w-full items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <MarqueeText
                      as="h1"
                      text={currentTrack?.title || 'Heaven Music'}
                      disabled={batterySaver}
                      touchCycle
                      className="font-display text-[20px] lg:text-[22px] font-bold tracking-tight text-white leading-tight"
                    />
                    {currentTrack?.explicit && <ExplicitBadge variant="on-dark" />}
                  </div>

                  {/* Clickable Artist Profile Avatar + Name + Verified Badge */}
                  {currentTrack?.artist && (
                    <button
                      type="button"
                      onClick={() => {
                        onViewArtist(
                          primaryArtistName || currentTrack.artist,
                          artistAvatarSrc || undefined,
                          matchedArtistObj?.id
                        );
                        onClose();
                      }}
                      className="group mt-1.5 inline-flex max-w-full items-center gap-2 text-left rounded-full pr-2 py-0.5 hover:bg-white/[0.08] transition-colors"
                    >
                      <span className="h-6 w-6 shrink-0 overflow-hidden rounded-full border border-white/25 bg-[#1b1b24]">
                        <ArtworkImage
                          src={artistAvatarSrc}
                          alt={currentTrack.artist}
                          className="h-full w-full"
                          iconSize={12}
                        />
                      </span>
                      <span className="truncate text-[14px] font-medium text-white/85 group-hover:text-white transition-colors">
                        {currentTrack.artist}
                      </span>
                      <VerifiedBadge size={15} title={t('verifiedArtist')} />
                    </button>
                  )}

                  {trackMetaLine && (
                    <p className="mt-1 text-[11px] font-normal text-white/50 truncate">
                      {trackMetaLine}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onToggleFavorite}
                  aria-label={t('favorite')}
                  className={`tactile-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-white/[0.08] ${
                    isFavorite ? 'text-rose-400' : 'text-white/75 hover:text-white'
                  }`}
                >
                  <Heart
                    size={19}
                    className={`transition-transform duration-200 ${isFavorite ? 'fill-rose-400 scale-110' : ''}`}
                  />
                </button>
              </div>

              <div className="w-full">
                <div className="mt-3 w-full">
                  <ProgressBar
                    audioRef={audioRef}
                    duration={duration}
                    isPlaying={isPlaying}
                    isVisible={isVisible}
                    onSeek={onSeek}
                  />
                </div>

                <div className="mt-2.5 flex w-full items-center justify-between px-1">
                  <button
                    type="button"
                    onClick={onToggleShuffle}
                    aria-label={t('shuffle')}
                    className={`tactile-btn flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/[0.08] ${
                      shuffle ? 'text-rose-400 bg-rose-500/15' : 'text-white/55 hover:text-white'
                    }`}
                  >
                    <Shuffle size={17} />
                  </button>
                  <button
                    type="button"
                    onClick={onPrev}
                    aria-label="Previous"
                    className="tactile-btn flex h-11 w-11 items-center justify-center rounded-full text-white/95 hover:bg-white/[0.1]"
                  >
                    <SkipBack size={23} className="fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={onTogglePlay}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="tactile-btn flex h-14 w-14 items-center justify-center rounded-full bg-white text-black shadow-[0_0_26px_rgba(255,255,255,0.42)]"
                  >
                    {isBuffering ? (
                      <Loader2 size={24} className="animate-spin text-black" />
                    ) : isPlaying ? (
                      <Pause size={24} className="fill-current" />
                    ) : (
                      <Play size={24} className="fill-current translate-x-[2px]" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onNext}
                    aria-label="Next"
                    className="tactile-btn flex h-11 w-11 items-center justify-center rounded-full text-white/95 hover:bg-white/[0.1]"
                  >
                    <SkipForward size={23} className="fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={onCycleRepeat}
                    aria-label="Repeat"
                    className={`tactile-btn flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/[0.08] ${
                      repeat !== 'off' ? 'text-rose-400 bg-rose-500/15' : 'text-white/55 hover:text-white'
                    }`}
                  >
                    {repeat === 'one' ? <Repeat1 size={17} /> : <Repeat size={17} />}
                  </button>
                </div>

                <div className="mt-3.5 flex w-full items-center gap-2.5 px-0.5">
                  <Volume2 size={14} className="shrink-0 text-white/60" />
                  <SlimSlider
                    value={volume}
                    onChange={onVolumeChange}
                    ariaLabel={t('volume')}
                    surfaceTone="dark"
                    className="w-full"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Right Column: Smooth Animated Lyrics OR Mix Queue */}
          <section className="col-span-7 flex h-full min-h-0 flex-col overflow-hidden py-3">
            <div
              key={desktopRightView}
              className={`flex h-full min-h-0 flex-col ${!batterySaver ? 'animate-view-expand' : ''}`}
            >
              {desktopRightView === 'lyrics' ? (
                <SyncedLyrics
                  track={currentTrack}
                  audioRef={audioRef}
                  isPlaying={isPlaying}
                  isVisible={isVisible}
                  isActiveView={isOpen && isLyricsVisible}
                  batterySaver={batterySaver}
                  chromeVisible={chromeVisible}
                  performanceTier={performanceTier}
                  lyricSize={lyricSize}
                  neonGlow={lyricNeonGlow}
                  onSeek={onSeek}
                  onDetectExplicit={onDetectExplicit}
                />
              ) : (
                <QueuePanel
                  queue={queue}
                  currentIndex={currentIndex}
                  isPlaying={isPlaying}
                  shuffle={shuffle}
                  repeat={repeat}
                  autoplay={autoplay}
                  autoMixStyle={autoMixStyle}
                  onSelectIndex={onSelectQueueIndex}
                  onRemoveIndex={onRemoveQueueIndex}
                  onReorder={onReorderQueue}
                  onToggleShuffle={onToggleShuffle}
                  onCycleRepeat={onCycleRepeat}
                  onToggleAutoplay={onToggleAutoplay}
                  onChangeAutoMixStyle={onChangeAutoMixStyle}
                />
              )}
            </div>
          </section>
        </div>

        {/* ================= MOBILE PORTRAIT FULL PLAYER (< md) ================= */}
        <div className="flex md:hidden h-full flex-col justify-between">
          {mobileSubView === 'player' ? (
            <div
              key="mobile-player"
              className={`flex flex-1 min-h-0 flex-col items-center justify-evenly py-1 ${
                !batterySaver ? 'animate-view-expand' : ''
              }`}
            >
              <div
                className="album-art-frame relative aspect-square w-[min(80vw,330px)] overflow-hidden rounded-2xl border border-white/[0.18] shadow-[0_22px_50px_-12px_rgba(0,0,0,0.78)]"
                style={{
                  transform: isPlaying
                    ? 'translate3d(0, 0, 0) scale(1)'
                    : 'translate3d(0, 0, 0) scale(0.91)',
                }}
              >
                <div className={`h-full w-full ${isPlaying && !batterySaver ? 'animate-album-sway' : ''}`}>
                  <ArtworkImage
                    src={currentTrack?.artwork}
                    alt={currentTrack?.title || 'Artwork'}
                    className="h-full w-full"
                    iconSize={56}
                  />
                </div>
              </div>

              <div className="w-full max-w-[340px]">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <MarqueeText
                        as="h1"
                        text={currentTrack?.title || 'Heaven Music'}
                        disabled={batterySaver}
                        touchCycle
                        className="font-display text-xl font-bold text-white"
                      />
                      {currentTrack?.explicit && <ExplicitBadge variant="on-dark" />}
                    </div>
                    {currentTrack?.artist && (
                      <button
                        type="button"
                        onClick={() => {
                          onViewArtist(
                            primaryArtistName || currentTrack.artist,
                            artistAvatarSrc || undefined,
                            matchedArtistObj?.id
                          );
                          onClose();
                        }}
                        className="mt-1 inline-flex max-w-full items-center gap-1.5 text-left"
                      >
                        <span className="h-5 w-5 shrink-0 overflow-hidden rounded-full border border-white/25 bg-[#1b1b24]">
                          <ArtworkImage
                            src={artistAvatarSrc}
                            alt={currentTrack.artist}
                            className="h-full w-full"
                            iconSize={10}
                          />
                        </span>
                        <span className="truncate text-[13.5px] font-medium text-white/85">
                          {currentTrack.artist}
                        </span>
                        <VerifiedBadge size={14} title={t('verifiedArtist')} />
                      </button>
                    )}
                    {trackMetaLine && (
                      <p className="mt-0.5 text-[11px] text-white/50 truncate">{trackMetaLine}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={onToggleFavorite}
                    aria-label={t('favorite')}
                    className={`tactile-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-white/[0.08] ${
                      isFavorite ? 'text-rose-400' : 'text-white/75'
                    }`}
                  >
                    <Heart
                      size={19}
                      className={`transition-transform duration-200 ${isFavorite ? 'fill-rose-400 scale-110' : ''}`}
                    />
                  </button>
                </div>

                <div className="mt-3">
                  <ProgressBar
                    audioRef={audioRef}
                    duration={duration}
                    isPlaying={isPlaying}
                    isVisible={isVisible}
                    onSeek={onSeek}
                  />
                </div>

                <div className="mt-2.5 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={onToggleShuffle}
                    aria-label={t('shuffle')}
                    className={`tactile-btn flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/[0.08] ${
                      shuffle ? 'text-rose-400 bg-rose-500/15' : 'text-white/55'
                    }`}
                  >
                    <Shuffle size={17} />
                  </button>
                  <button
                    type="button"
                    onClick={onPrev}
                    aria-label="Previous"
                    className="tactile-btn flex h-12 w-12 items-center justify-center rounded-full text-white/95 hover:bg-white/[0.08]"
                  >
                    <SkipBack size={25} className="fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={onTogglePlay}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="tactile-btn flex h-14 w-14 items-center justify-center rounded-full bg-white text-black shadow-[0_0_24px_rgba(255,255,255,0.4)]"
                  >
                    {isBuffering ? (
                      <Loader2 size={24} className="animate-spin text-black" />
                    ) : isPlaying ? (
                      <Pause size={24} className="fill-current" />
                    ) : (
                      <Play size={24} className="fill-current translate-x-[2px]" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onNext}
                    aria-label="Next"
                    className="tactile-btn flex h-12 w-12 items-center justify-center rounded-full text-white/95 hover:bg-white/[0.08]"
                  >
                    <SkipForward size={25} className="fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={onCycleRepeat}
                    aria-label="Repeat"
                    className={`tactile-btn flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/[0.08] ${
                      repeat !== 'off' ? 'text-rose-400 bg-rose-500/15' : 'text-white/55'
                    }`}
                  >
                    {repeat === 'one' ? <Repeat1 size={17} /> : <Repeat size={17} />}
                  </button>
                </div>

                {/* Slim Volume Control (Always Visible in Cover View) */}
                <div className="mt-3 flex items-center gap-2.5">
                  <Volume2 size={14} className="shrink-0 text-white/60" />
                  <SlimSlider
                    value={volume}
                    onChange={onVolumeChange}
                    ariaLabel={t('volume')}
                    surfaceTone="dark"
                    className="w-full"
                  />
                </div>
              </div>
            </div>
          ) : (
            /* Mobile Lyrics / Queue View: Artwork + Title + Lyrics stay clear; playback controls auto-hide when idle and wake immediately on touch */
            <div
              key={mobileSubView}
              className={`flex flex-1 min-h-0 flex-col pt-1 ${!batterySaver ? 'animate-view-expand' : ''}`}
            >
              {/* Docked Mini Cover + Title Header */}
              <div className="flex items-center gap-2.5 pb-2.5 border-b border-white/10">
                <button
                  type="button"
                  onClick={() => setMobileSubView('player')}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-white/15">
                    <ArtworkImage src={currentTrack?.artwork} alt={currentTrack?.title || 'Art'} className="h-full w-full" iconSize={18} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <MarqueeText
                        as="p"
                        text={currentTrack?.title || ''}
                        disabled={batterySaver}
                        touchCycle
                        className="text-[14px] font-bold text-white"
                      />
                      {currentTrack?.explicit && <ExplicitBadge variant="on-dark" />}
                    </div>
                    <p className="flex items-center gap-1 truncate text-xs text-white/70 mt-0.5">
                      <span className="truncate">{currentTrack?.artist}</span>
                      <VerifiedBadge size={12} title={t('verifiedArtist')} />
                    </p>
                  </div>
                </button>

                {mobileSubView === 'lyrics' && (
                  <div
                    role="group"
                    aria-label={t('lyricSize')}
                    className={`inline-flex shrink-0 items-center gap-0.5 rounded-full bg-white/[0.08] p-0.5 border border-white/10 ${autoHideClass}`}
                  >
                    {(
                      [
                        { id: 'small', short: 'S', label: 'Small' },
                        { id: 'medium', short: 'M', label: 'Medium' },
                        { id: 'large', short: 'L', label: 'Large' },
                      ] as const
                    ).map((opt) => {
                      const active = lyricSize === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onChangeLyricSize(opt.id)}
                          aria-label={opt.label}
                          title={opt.label}
                          className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-semibold transition-colors ${
                            active
                              ? 'bg-white text-black'
                              : 'text-white/65 hover:text-white'
                          }`}
                        >
                          {opt.short}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Lyrics or Mix Queue Area */}
              <div data-lyrics-scroll="true" className="flex-1 min-h-0 overflow-hidden pt-1">
                {mobileSubView === 'lyrics' ? (
                  <SyncedLyrics
                    track={currentTrack}
                    audioRef={audioRef}
                    isPlaying={isPlaying}
                    isVisible={isVisible}
                    isActiveView={isOpen && mobileSubView === 'lyrics'}
                    batterySaver={batterySaver}
                    chromeVisible={chromeVisible}
                    performanceTier={performanceTier}
                    lyricSize={lyricSize}
                    neonGlow={lyricNeonGlow}
                    onSeek={onSeek}
                    onDetectExplicit={onDetectExplicit}
                  />
                ) : (
                  <QueuePanel
                    queue={queue}
                    currentIndex={currentIndex}
                    isPlaying={isPlaying}
                    shuffle={shuffle}
                    repeat={repeat}
                    autoplay={autoplay}
                    autoMixStyle={autoMixStyle}
                    onSelectIndex={onSelectQueueIndex}
                    onRemoveIndex={onRemoveQueueIndex}
                    onReorder={onReorderQueue}
                    onToggleShuffle={onToggleShuffle}
                    onCycleRepeat={onCycleRepeat}
                    onToggleAutoplay={onToggleAutoplay}
                    onChangeAutoMixStyle={onChangeAutoMixStyle}
                  />
                )}
              </div>

              {/* Mobile Playback & Volume Controls inside Lyrics/Queue View (auto-hide when idle, return on touch) */}
              <div className={`shrink-0 pt-2 pb-1 space-y-2 border-t border-white/10 ${autoHideClass}`}>
                <ProgressBar
                  audioRef={audioRef}
                  duration={duration}
                  isPlaying={isPlaying}
                  isVisible={isVisible}
                  onSeek={onSeek}
                />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onPrev}
                      aria-label="Previous"
                      className="tactile-btn flex h-10 w-10 items-center justify-center rounded-full text-white/85 hover:bg-white/[0.08]"
                    >
                      <SkipBack size={21} className="fill-current" />
                    </button>
                    <button
                      type="button"
                      onClick={onTogglePlay}
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                      className="tactile-btn flex h-11 w-11 items-center justify-center rounded-full bg-white text-black shadow-[0_0_18px_rgba(255,255,255,0.35)]"
                    >
                      {isBuffering ? (
                        <Loader2 size={18} className="animate-spin text-black" />
                      ) : isPlaying ? (
                        <Pause size={19} className="fill-current" />
                      ) : (
                        <Play size={19} className="fill-current translate-x-[1px]" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={onNext}
                      aria-label="Next"
                      className="tactile-btn flex h-10 w-10 items-center justify-center rounded-full text-white/85 hover:bg-white/[0.08]"
                    >
                      <SkipForward size={21} className="fill-current" />
                    </button>
                  </div>

                  <div className="flex flex-1 max-w-[140px] items-center gap-2">
                    <Volume2 size={14} className="shrink-0 text-white/55" />
                    <SlimSlider
                      value={volume}
                      onChange={onVolumeChange}
                      ariaLabel={t('volume')}
                      surfaceTone="dark"
                      className="w-full"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Mode Bar (Lyrics / Tools / Mix Queue): always visible on Cover view, auto-hides when idle on Lyrics/Queue */}
          <div className={`flex justify-center pt-2 pb-1 ${mobileChromeClass}`}>
            <nav
              aria-label="Player Mode"
              className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-black/45 p-1"
            >
              <button
                type="button"
                onClick={() => setMobileSubView((v) => (v === 'lyrics' ? 'player' : 'lyrics'))}
                aria-label="Lyrics"
                className={`flex h-10 w-14 items-center justify-center rounded-full border transition-colors ${
                  mobileSubView === 'lyrics'
                    ? 'border-rose-400 text-rose-400'
                    : 'border-transparent text-white/65 hover:text-white'
                }`}
              >
                <MessageSquareQuote size={18} />
              </button>

              <button
                type="button"
                onClick={openToolsFromEvent}
                aria-label="Tools"
                className={`flex h-10 w-14 items-center justify-center rounded-full border transition-colors ${
                  isDetailsOpen
                    ? 'border-rose-400 text-rose-300'
                    : 'border-transparent text-white/65 hover:text-white'
                }`}
              >
                <SlidersHorizontal size={18} />
              </button>

              <button
                type="button"
                onClick={() => setMobileSubView((v) => (v === 'queue' ? 'player' : 'queue'))}
                aria-label="Mix Queue"
                className={`flex h-10 w-14 items-center justify-center rounded-full border transition-colors ${
                  mobileSubView === 'queue'
                    ? 'border-rose-400 text-rose-400'
                    : 'border-transparent text-white/65 hover:text-white'
                }`}
              >
                <ListMusic size={18} />
              </button>
            </nav>
          </div>
        </div>
      </div>

      {/* Anchored Popover Menu */}
      <DetailsModal
        isOpen={isDetailsOpen}
        onClose={() => setIsDetailsOpen(false)}
        anchorRect={toolsAnchorRect}
        track={currentTrack}
        volume={volume}
        onVolumeChange={onVolumeChange}
        crossfadeEnabled={crossfadeEnabled}
        onToggleCrossfade={onToggleCrossfade}
        autoMixStyle={autoMixStyle}
        onChangeAutoMixStyle={onChangeAutoMixStyle}
        batterySaver={batterySaver}
        onToggleBatterySaver={onToggleBatterySaver}
        lyricSize={lyricSize}
        onChangeLyricSize={onChangeLyricSize}
        sleepTimerMode={sleepTimerMode}
        sleepRemainingSec={sleepRemainingSec}
        onSelectSleepTimer={onSelectSleepTimer}
        isFavorite={isFavorite}
        onToggleFavorite={onToggleFavorite}
        isOffline={isOffline}
        isDownloading={isDownloading}
        onToggleOffline={onToggleOffline}
        playlists={playlists}
        onAddToPlaylist={onAddToPlaylist}
        onViewArtist={onViewArtist}
      />
    </div>
  );
};
