import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  EyeOff,
  Heart,
  Languages,
  ListMusic,
  Loader2,
  MessageSquareQuote,
  Minus,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Timer,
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
import { isPackagedAuthRuntime, openAuthInExternalBrowser } from '../utils/authPlatform';
import type { KaraokeScript, LyricFontMode, TranslationTarget } from '../utils/lyricsHelpers';
import {
  buildGeniusLyricsUrl,
  formatSyncOffsetLabel,
  stepSyncOffset,
} from '../utils/lyricsRedesignHelpers';
import { AmbientBackdrop } from './AmbientBackdrop';
import { ArtworkImage } from './ArtworkImage';
import { type AnchorRect, DetailsModal } from './DetailsModal';
import { ProgressBar } from './ProgressBar';
import { QueuePanel } from './QueuePanel';
import { SlimSlider } from './SlimSlider';
import { type LyricsMetaSnapshot, SyncedLyrics } from './SyncedLyrics';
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
  const { t, lang } = useI18n();
  const [mobileSubView, setMobileSubView] = useState<MobilePlayerSubView>('player');
  const [desktopRightView, setDesktopRightView] = useState<DesktopPlayerRightView>('lyrics');
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [toolsAnchorRect, setToolsAnchorRect] = useState<AnchorRect | null>(null);
  const [isFontMenuOpen, setIsFontMenuOpen] = useState(false);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [isReportPopoverOpen, setIsReportPopoverOpen] = useState(false);
  const [reportNotice, setReportNotice] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [isDesktopWindow, setIsDesktopWindow] = useState<boolean>(() => isDesktopWindowEnvironment());

  // Shared Lifted Lyrics Control State for Top-Edge Notch, Left-Edge Notch & Floating Tool Dock
  const [translationMode, setTranslationMode] = useState<TranslationTarget>('off');
  const [karaokeMode, setKaraokeMode] = useState<'off' | KaraokeScript>('off');
  const [fontMode, setFontMode] = useState<LyricFontMode>(() => {
    try {
      const saved = localStorage.getItem('heaven_lyric_font_mode');
      if (saved === 'auto' || saved === 'modern' || saved === 'bold' || saved === 'serif') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'auto';
  });
  const [syncOffsetSec, setSyncOffsetSec] = useState<number>(0);
  const [altIndex, setAltIndex] = useState<number>(0);
  const [customSearchQuery, setCustomSearchQuery] = useState<string>('');
  const [isLyricsSearchOpen, setIsLyricsSearchOpen] = useState<boolean>(false);
  const [lyricsHidden, setLyricsHidden] = useState<boolean>(false);
  const [lyricsMeta, setLyricsMeta] = useState<LyricsMetaSnapshot>({
    source: 'Apple TTML',
    mode: 'none',
    detectedLang: 'other',
    supportsKaraoke: false,
    isTranslating: false,
    hasDurationMismatch: false,
  });

  // Smooth open/close transition state (no instant pop/cut)
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isEntered, setIsEntered] = useState(isOpen);

  // Artist circular portrait lookup for the active artist
  const [fetchedArtistPortrait, setFetchedArtistPortrait] = useState<string>('');

  // 3-Second Auto-Hide UI state for mode-switching controls & tool buttons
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
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setIsEntered(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        if (raf2) cancelAnimationFrame(raf2);
      };
    }
    setIsEntered(false);
    setIsDetailsOpen(false);
    setIsFontMenuOpen(false);
    setIsMoreMenuOpen(false);
    setIsReportPopoverOpen(false);
    setReportNotice(null);
    const timer = window.setTimeout(() => setShouldRender(false), 240);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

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

  const hasAnyPopoverOpen =
    isDetailsOpen ||
    isFontMenuOpen ||
    isMoreMenuOpen ||
    isReportPopoverOpen;

  const wakeChrome = useCallback(() => {
    setChromeVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (isPlaying && !hasAnyPopoverOpen) {
      hideTimerRef.current = window.setTimeout(() => {
        setChromeVisible(false);
      }, 2400);
    }
  }, [isPlaying, hasAnyPopoverOpen]);

  useEffect(() => {
    if (!isOpen) return;
    wakeChrome();
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [isOpen, isPlaying, hasAnyPopoverOpen, mobileSubView, desktopRightView, wakeChrome]);

  const closeAllLyricsPopovers = useCallback(() => {
    setIsFontMenuOpen(false);
    setIsMoreMenuOpen(false);
    setIsReportPopoverOpen(false);
  }, []);

  const handleAdjustSyncOffset = useCallback((deltaOrZero: number) => {
    setSyncOffsetSec((prev) =>
      deltaOrZero === 0 ? 0 : stepSyncOffset(prev, deltaOrZero, -12, 12)
    );
  }, []);

  const handleCycleLyricsSource = useCallback(() => {
    setLyricsHidden(false);
    setAltIndex((a) => a + 1);
  }, []);

  const handleToggleTranslation = useCallback(() => {
    setTranslationMode((prev) => {
      const isCjkOrKo = lyricsMeta.detectedLang === 'ko' || lyricsMeta.detectedLang === 'ja';
      if (isCjkOrKo) {
        if (prev === 'off') return 'th';
        if (prev === 'th') return 'both';
        return 'off';
      }
      return prev === 'th' ? 'off' : 'th';
    });
  }, [lyricsMeta.detectedLang]);

  const openToolsFromEvent = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    closeAllLyricsPopovers();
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
      ? 'translate3d(0, 0, 0)'
      : 'translate3d(0, 26px, 0)';

  const mobileChromeClass = mobileSubView === 'player' ? 'opacity-100 transition-opacity duration-300' : autoHideClass;

  const isChromeVisuallyShown = chromeVisible || hasAnyPopoverOpen;
  const geniusLyricsUrl = currentTrack
    ? buildGeniusLyricsUrl(currentTrack.title, currentTrack.artist)
    : 'https://genius.com';

  const sourceChipLabel =
    lyricsMeta.source === 'Apple TTML' || lyricsMeta.source?.toLowerCase().includes('ttml')
      ? 'Apple TTML'
      : lyricsMeta.source && lyricsMeta.source !== 'none'
      ? lyricsMeta.source
      : 'LRCLIB';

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
        closeAllLyricsPopovers();
      }}
      onTouchStart={handleTouchStartSwipe}
      onTouchMove={handleTouchMoveSwipe}
      onTouchEnd={handleTouchEndSwipe}
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#09090c] text-white select-none"
      style={{
        opacity: dragOffsetY > 0 ? Math.max(0.45, 1 - dragOffsetY / 420) : isEntered ? 1 : 0,
        transform: motionTransform,
        transition:
          dragOffsetY > 0
            ? 'none'
            : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      {/* Living Dynamic Blurred Cover Art Backdrop */}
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

        {mobileSubView !== 'lyrics' && (
          <div className="h-1 w-10 rounded-full bg-white/30" aria-hidden="true" />
        )}

        <div className="flex items-center gap-1.5">
          {onSelectSleepTimer && mobileSubView !== 'lyrics' && (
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

      {/* Desktop Minimal Close & Queue Return Control (Top-Left, md+) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`hidden md:flex fixed top-3 left-3.5 z-50 items-center gap-2 transition-opacity duration-200 ${
          !isEntered ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={t('back')}
          title={t('back')}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-white/70 hover:bg-white/10 hover:text-white transition-colors"
        >
          <ChevronDown size={17} strokeWidth={1.75} />
        </button>

        {desktopRightView === 'queue' && (
          <button
            type="button"
            onClick={() => setDesktopRightView('lyrics')}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-black/45 border border-white/10 px-2.5 text-xs font-medium text-white/85 hover:bg-white/12 hover:text-white transition-colors"
          >
            <MessageSquareQuote size={13} strokeWidth={1.75} />
            <span>{lang === 'en' ? 'Back to Lyrics' : 'กลับไปหน้าเนื้อเพลง'}</span>
          </button>
        )}
      </div>

      {/* Top-Edge Notch Lyrics Pill — Compact Flush Matte Tab Scoped strictly to Lyrics View */}
      {isLyricsVisible && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`fixed top-0 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center transition-all duration-200 ease-out ${
            !isEntered
              ? '-translate-y-full opacity-0 pointer-events-none'
              : 'translate-y-0 opacity-100'
          }`}
        >
          <div className="relative flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-t-none rounded-b-2xl border-x border-b border-white/[0.16] bg-[#0e0e12] shadow-2xl max-w-[68vw] sm:max-w-[94vw]">
            {/* Left Inverted Curved Ear connecting seamlessly into top edge */}
            <svg
              aria-hidden="true"
              viewBox="0 0 14 14"
              className="pointer-events-none absolute top-0 right-[calc(100%-0.5px)] h-3.5 w-3.5 shrink-0"
            >
              <path d="M 14 0 L 0 0 A 14 14 0 0 1 14 14 Z" fill="#0e0e12" />
              <path d="M 0 0.5 A 13.5 13.5 0 0 1 13.5 14" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="1" />
            </svg>
            {/* Right Inverted Curved Ear connecting seamlessly into top edge */}
            <svg
              aria-hidden="true"
              viewBox="0 0 14 14"
              className="pointer-events-none absolute top-0 left-[calc(100%-0.5px)] h-3.5 w-3.5 shrink-0"
            >
              <path d="M 0 0 L 14 0 A 14 14 0 0 0 0 14 Z" fill="#0e0e12" />
              <path d="M 14 0.5 A 13.5 13.5 0 0 0 0.5 14" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="1" />
            </svg>
            {/* A. Lyrics Source Switcher */}
            <button
              type="button"
              onClick={handleCycleLyricsSource}
              title={lang === 'en' ? 'Switch Lyrics Source' : 'สลับแหล่งเนื้อเพลง'}
              className="inline-flex h-6 items-center gap-1.5 rounded-lg px-1.5 sm:px-2 text-[10.5px] sm:text-[11px] font-medium text-white/85 hover:bg-white/10 hover:text-white transition-colors whitespace-nowrap"
            >
              <Sparkles size={11.5} strokeWidth={1.75} className="text-white/75 shrink-0" />
              <span className="max-w-[68px] sm:max-w-[110px] truncate">{sourceChipLabel}</span>
            </button>

            <span className="h-3 w-px bg-white/12 shrink-0" aria-hidden="true" />

            {/* B. Genius Direct Link */}
            <a
              href={geniusLyricsUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                if (isPackagedAuthRuntime()) {
                  e.preventDefault();
                  void openAuthInExternalBrowser(geniusLyricsUrl);
                }
              }}
              title="Genius Lyrics"
              className="inline-flex h-6 items-center gap-1 rounded-lg px-1.5 text-[11px] font-medium text-white/70 hover:bg-white/10 hover:text-white transition-colors whitespace-nowrap"
            >
              <ExternalLink size={11.5} strokeWidth={1.75} />
              <span className="hidden sm:inline">Genius</span>
            </a>

            <span className="h-3 w-px bg-white/12 shrink-0" aria-hidden="true" />

            {/* C. Sync Offset Stepper (0.1s increments) */}
            <div className="inline-flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => handleAdjustSyncOffset(-0.1)}
                aria-label="Lyrics timing -0.1s"
                className="flex h-6 w-6 items-center justify-center rounded-md text-white/70 hover:bg-white/10 hover:text-white transition-colors"
              >
                <Minus size={11} strokeWidth={2} />
              </button>
              <button
                type="button"
                onClick={() => handleAdjustSyncOffset(0)}
                title={lang === 'en' ? 'Reset offset to 0.0s' : 'รีเซ็ต 0.0s'}
                className={`inline-flex items-center justify-center gap-1 min-w-[46px] h-6 rounded-md px-1 font-mono-tabular text-[11px] font-medium transition-colors ${
                  Math.abs(syncOffsetSec) >= 0.05
                    ? 'bg-white/15 text-white'
                    : 'text-white/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Timer size={11} strokeWidth={1.75} className="text-white/65 shrink-0 hidden sm:inline" />
                <span>{formatSyncOffsetLabel(syncOffsetSec)}</span>
              </button>
              <button
                type="button"
                onClick={() => handleAdjustSyncOffset(0.1)}
                aria-label="Lyrics timing +0.1s"
                className="flex h-6 w-6 items-center justify-center rounded-md text-white/70 hover:bg-white/10 hover:text-white transition-colors"
              >
                <Plus size={11} strokeWidth={2} />
              </button>
            </div>

            <span className="h-3 w-px bg-white/12 shrink-0" aria-hidden="true" />

            {/* D. Report / Recover Lyrics */}
            <button
              type="button"
              onClick={() => {
                setIsReportPopoverOpen((v) => !v);
                setIsFontMenuOpen(false);
                setIsMoreMenuOpen(false);
              }}
              aria-label={lang === 'en' ? 'Report lyrics issue' : 'แจ้งปัญหาเนื้อเพลง'}
              title={lang === 'en' ? 'Report or fix lyrics' : 'แจ้งปัญหาหรือค้นหาเนื้อเพลงใหม่'}
              className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors ${
                isReportPopoverOpen
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'text-white/70 hover:bg-white/10 hover:text-white'
              }`}
            >
              <AlertTriangle size={12} strokeWidth={1.75} />
            </button>
          </div>

          {/* Report & Mismatch Popover */}
          {isReportPopoverOpen && (
            <div className="animate-popover-in mt-1.5 w-64 rounded-2xl bg-[#121215] border border-white/10 p-2 shadow-2xl text-xs text-white space-y-1">
              <p className="px-2 py-1 text-[11px] font-semibold text-white/55">
                {lang === 'en' ? 'Lyrics Issue & Recovery' : 'แจ้งปัญหาและแก้ไขเนื้อเพลง'}
              </p>
              {reportNotice && (
                <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1.5 text-[11px] text-emerald-200">
                  {reportNotice}
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  handleCycleLyricsSource();
                  setReportNotice(
                    lang === 'en'
                      ? 'Logged mismatch & switched to next source.'
                      : 'บันทึกแจ้งเตือนและสลับไปยังแหล่งสำรองแล้ว'
                  );
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/10 transition-colors"
              >
                <AlertTriangle size={14} strokeWidth={1.75} className="text-amber-300 shrink-0" />
                <span>{lang === 'en' ? 'Report Out-of-Sync & Switch' : 'แจ้งเนื้อไม่ตรงและสลับแหล่ง'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsLyricsSearchOpen(true);
                  setIsReportPopoverOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/10 transition-colors"
              >
                <Search size={14} strokeWidth={1.75} className="text-white/70 shrink-0" />
                <span>{lang === 'en' ? 'Search Lyrics Manually' : 'ค้นหาเนื้อเพลงด้วยตัวเอง'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setLyricsHidden((h) => !h);
                  setIsReportPopoverOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/10 transition-colors"
              >
                <EyeOff size={14} strokeWidth={1.75} className="text-white/70 shrink-0" />
                <span>
                  {lyricsHidden
                    ? lang === 'en'
                      ? 'Show Lyrics'
                      : 'แสดงเนื้อเพลง'
                    : lang === 'en'
                    ? 'Hide Lyrics'
                    : 'ซ่อนเนื้อเพลง'}
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Content */}
      <div className="relative z-10 flex-1 min-h-0 w-full max-w-[1520px] mx-auto px-4 sm:px-8 lg:px-14 pb-safe">
        {/* ================= DESKTOP & TABLET LANDSCAPE (md+) ================= */}
        <div
          className={`hidden md:flex h-full items-center justify-center gap-12 lg:gap-16 xl:gap-24 ${
            isDesktopWindow ? 'pt-8 pb-4' : 'py-4'
          }`}
        >
          {/* Left Column: Clean Album Art, Compact Track Title + Artist Row, Progress, Clean Vector Transport */}
          <section className="shrink-0 flex h-full flex-col items-center justify-center">
            <div className="flex w-[330px] xl:w-[390px] 2xl:w-[440px] flex-col items-center">
              <div
                className="album-art-frame relative h-[330px] w-[330px] xl:h-[390px] xl:w-[390px] 2xl:h-[440px] 2xl:w-[440px] overflow-hidden rounded-xl border border-white/10 shadow-[0_24px_60px_rgba(0,0,0,0.45)] transition-transform duration-500 ease-out"
                style={{
                  transform: isPlaying
                    ? 'translate3d(0, 0, 0) scale(1)'
                    : 'translate3d(0, 0, 0) scale(0.96)',
                }}
              >
                <ArtworkImage
                  src={currentTrack?.artwork}
                  alt={currentTrack?.title || 'Album Artwork'}
                  className="h-full w-full"
                  iconSize={64}
                />
              </div>

              <div className="mt-4 relative z-10 flex w-full items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <MarqueeText
                      as="h1"
                      text={currentTrack?.title || 'Heaven Music'}
                      disabled={batterySaver}
                      touchCycle
                      className="font-display text-[17px] lg:text-[18px] font-bold tracking-tight text-white leading-snug"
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
                      className="group mt-0.5 inline-flex max-w-full items-center gap-1.5 text-left rounded-md pr-1.5 py-0.5 hover:bg-white/[0.08] transition-colors"
                    >
                      <span className="h-4.5 w-4.5 shrink-0 overflow-hidden rounded-full border border-white/20 bg-[#1b1b24]">
                        <ArtworkImage
                          src={artistAvatarSrc}
                          alt={currentTrack.artist}
                          className="h-full w-full"
                          iconSize={10}
                        />
                      </span>
                      <span className="truncate text-[13px] font-medium text-white/75 group-hover:text-white transition-colors">
                        {currentTrack.artist}
                      </span>
                      <VerifiedBadge size={13} title={t('verifiedArtist')} />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onToggleFavorite}
                  aria-label={t('favorite')}
                  className={`tactile-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.12] hover:bg-white/[0.20] transition-colors ${
                    isFavorite ? 'text-rose-400' : 'text-white/90 hover:text-white'
                  }`}
                >
                  <Heart
                    size={16}
                    strokeWidth={1.9}
                    className={`transition-transform duration-200 ${isFavorite ? 'fill-rose-400 scale-110' : ''}`}
                  />
                </button>
              </div>

              <div className="w-full">
                <div className="mt-2.5 w-full">
                  <ProgressBar
                    audioRef={audioRef}
                    duration={duration}
                    isPlaying={isPlaying}
                    isVisible={isVisible}
                    onSeek={onSeek}
                  />
                </div>

                <div className="mt-2 flex w-full items-center justify-center gap-6">
                  <button
                    type="button"
                    onClick={onToggleShuffle}
                    aria-label={t('shuffle')}
                    className={`tactile-btn flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/[0.08] ${
                      shuffle ? 'text-white bg-white/[0.12]' : 'text-white/60 hover:text-white'
                    }`}
                  >
                    <Shuffle size={16} strokeWidth={1.85} />
                  </button>
                  <button
                    type="button"
                    onClick={onPrev}
                    aria-label="Previous"
                    className="tactile-btn flex h-10 w-10 items-center justify-center rounded-full text-white/90 hover:bg-white/[0.08]"
                  >
                    <SkipBack size={21} className="fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={onTogglePlay}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="tactile-btn flex h-11 w-11 items-center justify-center rounded-full text-white hover:bg-white/[0.10]"
                  >
                    {isBuffering ? (
                      <Loader2 size={24} className="animate-spin text-white" />
                    ) : isPlaying ? (
                      <Pause size={26} className="fill-current" />
                    ) : (
                      <Play size={26} className="fill-current translate-x-[1px]" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onNext}
                    aria-label="Next"
                    className="tactile-btn flex h-10 w-10 items-center justify-center rounded-full text-white/90 hover:bg-white/[0.08]"
                  >
                    <SkipForward size={21} className="fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={onCycleRepeat}
                    aria-label="Repeat"
                    className={`tactile-btn flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/[0.08] ${
                      repeat !== 'off' ? 'text-white bg-white/[0.12]' : 'text-white/60 hover:text-white'
                    }`}
                  >
                    {repeat === 'one' ? <Repeat1 size={16} strokeWidth={1.85} /> : <Repeat size={16} strokeWidth={1.85} />}
                  </button>
                </div>

                <div className="mt-3 flex w-full items-center gap-2.5 px-0.5">
                  <Volume2 size={14} className="shrink-0 text-white/65" />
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

          {/* Right Column: Wide Fluid Lyrics Column OR Mix Queue */}
          <section className="flex-1 max-w-3xl min-w-0 flex h-full min-h-0 flex-col overflow-hidden py-3">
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
                  translationMode={translationMode}
                  onChangeTranslationMode={setTranslationMode}
                  karaokeMode={karaokeMode}
                  onChangeKaraokeMode={setKaraokeMode}
                  fontMode={fontMode}
                  onChangeFontMode={setFontMode}
                  syncOffsetSec={syncOffsetSec}
                  onChangeSyncOffsetSec={setSyncOffsetSec}
                  altIndex={altIndex}
                  onChangeAltIndex={setAltIndex}
                  customSearchQuery={customSearchQuery}
                  onChangeCustomSearchQuery={setCustomSearchQuery}
                  isSearchOpen={isLyricsSearchOpen}
                  onSetIsSearchOpen={setIsLyricsSearchOpen}
                  lyricsHidden={lyricsHidden}
                  onSetLyricsHidden={setLyricsHidden}
                  onMetaChange={setLyricsMeta}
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
                    translationMode={translationMode}
                    onChangeTranslationMode={setTranslationMode}
                    karaokeMode={karaokeMode}
                    onChangeKaraokeMode={setKaraokeMode}
                    fontMode={fontMode}
                    onChangeFontMode={setFontMode}
                    syncOffsetSec={syncOffsetSec}
                    onChangeSyncOffsetSec={setSyncOffsetSec}
                    altIndex={altIndex}
                    onChangeAltIndex={setAltIndex}
                    customSearchQuery={customSearchQuery}
                    onChangeCustomSearchQuery={setCustomSearchQuery}
                    isSearchOpen={isLyricsSearchOpen}
                    onSetIsSearchOpen={setIsLyricsSearchOpen}
                    lyricsHidden={lyricsHidden}
                    onSetLyricsHidden={setLyricsHidden}
                    onMetaChange={setLyricsMeta}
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

      {/* Unified Floating Tool Dock — Single Clean Obsidian Matte Pill (Bottom-Right) */}
      {(isDesktop || mobileSubView === 'lyrics') && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`fixed bottom-[174px] md:bottom-5 right-3 sm:right-5 z-40 transition-all duration-200 ease-out ${
            !isEntered
              ? 'translate-y-4 opacity-0 pointer-events-none'
              : isChromeVisuallyShown
              ? 'translate-y-0 opacity-100'
              : 'translate-y-0 opacity-0 pointer-events-none'
          }`}
        >
          {/* Font Style & Text Size Popover */}
          {isFontMenuOpen && (
            <div className="animate-popover-in absolute bottom-full right-0 mb-2.5 w-60 rounded-2xl bg-[#121215] border border-white/10 p-3 shadow-2xl space-y-2.5 text-xs text-white">
              <div>
                <p className="text-[11px] font-semibold text-white/55 mb-1.5">
                  {lang === 'en' ? 'Lyric Font Style' : 'สไตล์ตัวอักษร'}
                </p>
                <div className="grid grid-cols-4 gap-1 rounded-xl bg-white/[0.06] p-1">
                  {(
                    [
                      { id: 'auto', label: 'Auto' },
                      { id: 'modern', label: 'Modern' },
                      { id: 'bold', label: 'Bold' },
                      { id: 'serif', label: 'Serif' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setFontMode(opt.id)}
                      className={`h-7 rounded-lg text-[11px] font-semibold transition-colors ${
                        fontMode === opt.id
                          ? 'bg-white text-black'
                          : 'text-white/75 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-[11px] font-semibold text-white/55 mb-1.5">
                  {t('lyricSize')}
                </p>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/[0.06] p-1">
                  {(
                    [
                      { id: 'small', label: 'Small' },
                      { id: 'medium', label: 'Medium' },
                      { id: 'large', label: 'Large' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeLyricSize(opt.id)}
                      className={`h-7 rounded-lg text-[11px] font-semibold transition-colors ${
                        lyricSize === opt.id
                          ? 'bg-white text-black'
                          : 'text-white/75 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* More Popover (Sync Badge, Karaoke Reading, Search, Hide Lyrics, Audio Tools) */}
          {isMoreMenuOpen && (
            <div className="animate-popover-in absolute bottom-full right-0 mb-2.5 w-64 rounded-2xl bg-[#121215] border border-white/10 p-2.5 shadow-2xl space-y-2 text-xs text-white">
              <div className="flex items-center justify-between px-2 py-1 rounded-xl bg-white/[0.05]">
                <span className="text-[11px] text-white/60">
                  {lang === 'en' ? 'Active Sync' : 'แหล่งซิงก์'}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300">
                  <Sparkles size={11} strokeWidth={1.75} />
                  <span>{sourceChipLabel}</span>
                </span>
              </div>

              {lyricsMeta.supportsKaraoke && (
                <div className="space-y-1 px-1">
                  <p className="text-[11px] font-semibold text-white/55">
                    {lang === 'en' ? 'Karaoke Reading' : 'คำอ่านคาราโอเกะ'}
                  </p>
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/[0.06] p-1">
                    {(
                      [
                        { id: 'off', label: lang === 'en' ? 'Off' : 'ปิด' },
                        { id: 'romaji', label: 'Romaji' },
                        { id: 'thai', label: lang === 'en' ? 'Thai' : 'ไทย' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setKaraokeMode(opt.id)}
                        className={`h-7 rounded-lg text-[11px] font-semibold transition-colors ${
                          karaokeMode === opt.id
                            ? 'bg-white text-black'
                            : 'text-white/75 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setIsLyricsSearchOpen(true);
                  setIsMoreMenuOpen(false);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/10 transition-colors"
              >
                <Search size={14} strokeWidth={1.75} className="text-white/70 shrink-0" />
                <span>{lang === 'en' ? 'Search Lyrics Manually' : 'ค้นหาเนื้อเพลงด้วยชื่ออื่น'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setLyricsHidden((h) => !h);
                  setIsMoreMenuOpen(false);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/10 transition-colors"
              >
                <EyeOff size={14} strokeWidth={1.75} className="text-white/70 shrink-0" />
                <span>
                  {lyricsHidden
                    ? lang === 'en'
                      ? 'Show Lyrics'
                      : 'แสดงเนื้อเพลง'
                    : lang === 'en'
                    ? 'Hide Lyrics'
                    : 'ซ่อนเนื้อเพลง'}
                </span>
              </button>

              <button
                type="button"
                onClick={openToolsFromEvent}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/10 transition-colors"
              >
                <SlidersHorizontal size={14} strokeWidth={1.75} className="text-white/70 shrink-0" />
                <span>{t('toolsTitle')}</span>
              </button>
            </div>
          )}

          {/* Bottom-Right Subtle Floating Tool Dock (Auto-hides cleanly when playing & idle) */}
          <div className="flex items-center gap-1 px-2 py-1 rounded-xl bg-black/45 border border-white/[0.08] shadow-2xl">
            {/* 1. Translate TH */}
            <button
              type="button"
              onClick={handleToggleTranslation}
              aria-label={lang === 'en' ? 'Translate to Thai' : 'แปลไทย'}
              className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold transition-colors ${
                translationMode !== 'off'
                  ? 'bg-white text-black'
                  : 'text-white/75 hover:bg-white/10 hover:text-white'
              }`}
            >
              {lyricsMeta.isTranslating ? (
                <Loader2 size={13} strokeWidth={1.75} className="animate-spin" />
              ) : (
                <Languages size={13} strokeWidth={1.75} />
              )}
              <span className="hidden sm:inline">TH</span>
            </button>

            {/* 2. Font Style Aa */}
            <button
              type="button"
              onClick={() => {
                setIsFontMenuOpen((v) => !v);
                setIsMoreMenuOpen(false);
                setIsReportPopoverOpen(false);
              }}
              aria-label={lang === 'en' ? 'Font Style' : 'รูปแบบฟอนต์'}
              className={`inline-flex h-7 items-center justify-center rounded-lg px-2 text-[11px] font-bold transition-colors ${
                isFontMenuOpen
                  ? 'bg-white text-black'
                  : 'text-white/75 hover:bg-white/10 hover:text-white'
              }`}
            >
              Aa
            </button>

            {/* 3. Up Next */}
            <button
              type="button"
              onClick={() => {
                if (isDesktop) {
                  setDesktopRightView((v) => (v === 'queue' ? 'lyrics' : 'queue'));
                } else {
                  setMobileSubView((v) => (v === 'queue' ? 'lyrics' : 'queue'));
                }
              }}
              aria-label={lang === 'en' ? 'Up Next' : 'คิวถัดไป'}
              title={lang === 'en' ? 'Up Next' : 'คิวถัดไป'}
              className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                (isDesktop && desktopRightView === 'queue') || (!isDesktop && mobileSubView === 'queue')
                  ? 'bg-white text-black'
                  : 'text-white/75 hover:bg-white/10 hover:text-white'
              }`}
            >
              <ListMusic size={14} strokeWidth={1.75} />
            </button>

            {/* 4. Download / Save */}
            <button
              type="button"
              onClick={onToggleOffline}
              aria-label={t('saveOffline')}
              title={t('saveOffline')}
              className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                isOffline
                  ? 'text-emerald-400 hover:bg-white/10'
                  : 'text-white/75 hover:bg-white/10 hover:text-white'
              }`}
            >
              {isDownloading ? (
                <Loader2 size={14} strokeWidth={1.75} className="animate-spin text-white" />
              ) : isOffline ? (
                <CheckCircle2 size={14} strokeWidth={1.75} />
              ) : (
                <Download size={14} strokeWidth={1.75} />
              )}
            </button>

            {/* 5. More ... */}
            <button
              type="button"
              onClick={() => {
                setIsMoreMenuOpen((v) => !v);
                setIsFontMenuOpen(false);
                setIsReportPopoverOpen(false);
              }}
              aria-label={lang === 'en' ? 'More lyrics options' : 'ตัวเลือกเพิ่มเติม'}
              className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                isMoreMenuOpen
                  ? 'bg-white text-black'
                  : 'text-white/75 hover:bg-white/10 hover:text-white'
              }`}
            >
              <MoreHorizontal size={14} strokeWidth={1.75} />
            </button>
          </div>
        </div>
      )}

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
