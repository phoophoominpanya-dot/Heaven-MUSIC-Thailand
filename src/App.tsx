import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BatteryCharging,
  CheckCircle2,
  Download,
  FolderHeart,
  Home,
  Mic2,
  Moon,
  Search,
  Settings,
  Sparkles,
  Sun,
  Timer,
  User,
  WifiOff,
  X,
} from 'lucide-react';
import { DesktopTitlebar } from './components/DesktopTitlebar';
import { FloatingDock } from './components/FloatingDock';
import { FullPlayerModal } from './components/FullPlayerModal';
import { HelpCenterModal } from './components/HelpCenterModal';
import { MyProfileModal } from './components/MyProfileModal';
import { ShareLyricsModal, TrackContextMenu } from './components/TrackContextMenu';
import { AccountView } from './components/views/AccountView';
import { ArtistsView } from './components/views/ArtistsView';
import { BrowseView } from './components/views/BrowseView';
import { LibraryView } from './components/views/LibraryView';
import { ListenNowView } from './components/views/ListenNowView';
import { SettingsView } from './components/views/SettingsView';
import { useAppUpdater } from './hooks/useAppUpdater';
import { useDualDeckPlayer } from './hooks/useDualDeckPlayer';
import { useLibrary } from './hooks/useLibrary';
import { usePageVisibility } from './hooks/usePageVisibility';
import { usePWAInstall } from './hooks/usePWAInstall';
import { useTrackAccentColor } from './hooks/useTrackAccentColor';
import { fetchHomeCatalogClient } from './utils/clientCatalog';
import { type AppLanguage, LanguageProvider, useI18n } from './i18n/useTranslation';
import type {
  AnimationLevel,
  AppTab,
  ArtistSummary,
  HelpCenterIssue,
  LyricTextSize,
  MoodPlaylist,
  PerformancePreference,
  SleepTimerMode,
  ThemeMode,
  TrackItem,
} from './types/music';
import { detectDevicePerformance, resolveEffectivePerformanceTier } from './utils/devicePerformance';
import { getPinnedArtistPortrait } from './utils/mediaCache';
import { loadCustomProfile } from './utils/userProfileStore';
import {
  clearDiscordRpcActivity,
  detectDesktopRuntime,
  isDesktopWindowEnvironment,
  setDiscordRpcEnabled as syncDiscordRpcEnabled,
  subscribeDesktopWindowEnvironment,
  subscribeWindowState,
  updateDiscordRpcActivity,
} from './utils/windowBridge';

const TabTransitionShell: React.FC<{ animate: boolean; children: React.ReactNode }> = ({ animate, children }) => {
  const [settled, setSettled] = useState(!animate);

  useEffect(() => {
    if (!animate) {
      setSettled(true);
      return;
    }
    setSettled(false);
    const timer = window.setTimeout(() => setSettled(true), 400);
    return () => window.clearTimeout(timer);
  }, [animate]);

  return (
    <div
      className={animate && !settled ? 'animate-tab-enter' : undefined}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) setSettled(true);
      }}
    >
      {children}
    </div>
  );
};

const BATTERY_SAVER_KEY = 'cadence_battery_saver_v1';
const PERFORMANCE_MODE_KEY = 'heaven_performance_mode_v1';
const LYRIC_SIZE_KEY = 'cadence_lyric_size_v1';
const ANIMATION_LEVEL_KEY = 'cadence_animation_level_v1';
const DYNAMIC_THEME_KEY = 'cadence_dynamic_theme_v1';
const LYRIC_NEON_KEY = 'cadence_lyric_neon_v1';
const SHOW_RECENTS_KEY = 'cadence_show_home_recents_v1';
const SHOW_ARTISTS_KEY = 'cadence_show_home_artists_v1';
const THEME_MODE_KEY = 'heaven_theme_mode_v1';
const APP_LANG_KEY = 'heaven_language_v1';
const DISCORD_RPC_KEY = 'heaven_discord_rpc_enabled_v1';

function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    const val = localStorage.getItem(key);
    if (val === 'true') return true;
    if (val === 'false') return false;
  } catch {
    // ignore
  }
  return fallback;
}

function formatCompactTimer(sec: number, lang: AppLanguage): string {
  const m = Math.max(0, Math.ceil(sec / 60));
  return lang === 'en' ? `${m}m` : `${m}น.`;
}

type HomePayload = {
  playlists: MoodPlaylist[];
  artists: ArtistSummary[];
  featuredTracks: TrackItem[];
  calmTracks: TrackItem[];
};

const homeResponseCache = new Map<AppLanguage, HomePayload>();

function AppContent({
  themeMode,
  onChangeThemeMode,
}: {
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
}) {
  const { t, lang, setLang } = useI18n();
  const library = useLibrary();

  const [sleepTimerMode, setSleepTimerMode] = useState<SleepTimerMode>('off');
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);
  const [isTimerMenuOpen, setIsTimerMenuOpen] = useState(false);

  const handleStopAfterTrackCompleted = useCallback(() => {
    setSleepTimerMode('off');
    setSleepRemainingSec(null);
  }, []);

  const [homeData, setHomeData] = useState<HomePayload>(
    () =>
      homeResponseCache.get(lang) || {
        playlists: [],
        artists: [],
        featuredTracks: [],
        calmTracks: [],
      }
  );
  const [isHomeLoading, setIsHomeLoading] = useState(() => !homeResponseCache.has(lang));

  const allHomeTracks = useMemo(() => {
    const map = new Map<string, TrackItem>();
    for (const tItem of homeData.featuredTracks) {
      if (tItem?.id) map.set(tItem.id, tItem);
    }
    for (const tItem of homeData.calmTracks) {
      if (tItem?.id) map.set(tItem.id, tItem);
    }
    for (const pl of homeData.playlists) {
      for (const tItem of pl.tracks || []) {
        if (tItem?.id) map.set(tItem.id, tItem);
      }
    }
    return Array.from(map.values());
  }, [homeData]);

  const fallbackTracksRef = useRef<TrackItem[]>(allHomeTracks);
  fallbackTracksRef.current = allHomeTracks;

  const [helpCenterIssue, setHelpCenterIssue] = useState<HelpCenterIssue | null>(null);
  const [isRetryingHelpIssue, setIsRetryingHelpIssue] = useState(false);
  const [isMvPlaying, setIsMvPlaying] = useState(false);
  const [isDesktopWin, setIsDesktopWin] = useState<boolean>(() => isDesktopWindowEnvironment());
  const [isWindowMaximized, setIsWindowMaximized] = useState(false);
  const [discordRpcEnabled, setDiscordRpcEnabled] = useState<boolean>(() =>
    readBoolPref(DISCORD_RPC_KEY, true)
  );

  const isDesktopRounded = isDesktopWin && !isWindowMaximized;

  useEffect(() => {
    const unsubEnv = subscribeDesktopWindowEnvironment(setIsDesktopWin);
    const unsubMax = subscribeWindowState(setIsWindowMaximized);
    return () => {
      unsubEnv();
      unsubMax();
    };
  }, []);

  useEffect(() => {
    const shouldClipTransparent = isDesktopRounded && detectDesktopRuntime() !== 'browser';
    document.documentElement.classList.toggle('desktop-rounded', shouldClipTransparent);
    return () => {
      document.documentElement.classList.remove('desktop-rounded');
    };
  }, [isDesktopRounded]);

  useEffect(() => {
    try {
      localStorage.setItem(DISCORD_RPC_KEY, String(discordRpcEnabled));
    } catch {
      // ignore
    }
    void syncDiscordRpcEnabled(discordRpcEnabled);
  }, [discordRpcEnabled]);
  const parseHashRoute = useCallback((): { tab: AppTab; artist: string | null; artistId: string | null } => {
    if (typeof window === 'undefined') return { tab: 'listen', artist: null, artistId: null };
    const rawHash = window.location.hash.replace(/^#\/?/, '').trim();
    if (!rawHash) return { tab: 'listen', artist: null, artistId: null };
    const [pathPart, queryPart = ''] = rawHash.split('?');
    const parts = pathPart.split('/').filter(Boolean);
    const first = (parts[0] || '').toLowerCase();
    const params = new URLSearchParams(queryPart);
    const artistId = params.get('id')?.trim() || null;

    if ((first === 'artist' || first === 'artists') && parts[1]) {
      try {
        return {
          tab: 'artists',
          artist: decodeURIComponent(parts.slice(1).join('/')),
          artistId,
        };
      } catch (err) {
        console.warn('[ArtistProfile] Failed to decode artist hash param:', parts[1], err);
        return { tab: 'artists', artist: parts.slice(1).join('/'), artistId };
      }
    }
    const validTabs: AppTab[] = ['listen', 'browse', 'artists', 'library', 'settings', 'account'];
    if (validTabs.includes(first as AppTab)) {
      return { tab: first as AppTab, artist: null, artistId: null };
    }
    return { tab: 'listen', artist: null, artistId: null };
  }, []);

  const initialRouteRef = useRef<{ tab: AppTab; artist: string | null; artistId: string | null } | null>(null);
  if (initialRouteRef.current === null) {
    initialRouteRef.current = (() => {
      if (typeof window === 'undefined') return { tab: 'listen', artist: null, artistId: null };
      const rawHash = window.location.hash.replace(/^#\/?/, '').trim();
      if (!rawHash) return { tab: 'listen', artist: null, artistId: null };
      const [pathPart, queryPart = ''] = rawHash.split('?');
      const parts = pathPart.split('/').filter(Boolean);
      const first = (parts[0] || '').toLowerCase();
      const params = new URLSearchParams(queryPart);
      const artistId = params.get('id')?.trim() || null;
      if ((first === 'artist' || first === 'artists') && parts[1]) {
        try {
          return { tab: 'artists', artist: decodeURIComponent(parts.slice(1).join('/')), artistId };
        } catch {
          return { tab: 'artists', artist: parts.slice(1).join('/'), artistId };
        }
      }
      const valid: AppTab[] = ['listen', 'browse', 'artists', 'library', 'settings', 'account'];
      return { tab: valid.includes(first as AppTab) ? (first as AppTab) : 'listen', artist: null, artistId: null };
    })();
  }

  const [activeTab, setActiveTab] = useState<AppTab>(initialRouteRef.current.tab);
  const [selectedArtistName, setSelectedArtistName] = useState<string | null>(initialRouteRef.current.artist);
  const [selectedArtistId, setSelectedArtistId] = useState<string | null>(initialRouteRef.current.artistId);
  const isViewingArtistProfile = activeTab === 'artists' && Boolean(selectedArtistName);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleHashChange = () => {
      const next = parseHashRoute();
      setActiveTab(next.tab);
      setSelectedArtistName(next.artist);
      setSelectedArtistId(next.artistId);
      if (!next.artist) {
        setSelectedArtistArtwork(null);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [parseHashRoute]);

  const [contextMenuTarget, setContextMenuTarget] = useState<{
    track: TrackItem;
    anchor: { x: number; y: number } | null;
  } | null>(null);
  const [shareLyricsTrack, setShareLyricsTrack] = useState<TrackItem | null>(null);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [customAvatarUrl, setCustomAvatarUrl] = useState<string>(() => loadCustomProfile().avatarDataUrl);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastMessage(message);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const cloudHealth = useMemo(
    () => ({
      isConfigured: library.cloudConfigInfo.isConfigured,
      isSignedIn: Boolean(library.cloudUser),
      isSyncing: library.cloudSyncing,
      cloudError: library.cloudError,
    }),
    [library.cloudConfigInfo.isConfigured, library.cloudUser, library.cloudSyncing, library.cloudError]
  );

  const currentPageContext = useMemo(() => {
    if (selectedArtistName) return `Artist Page (${selectedArtistName})`;
    return `Tab: ${activeTab}`;
  }, [activeTab, selectedArtistName]);

  const player = useDualDeckPlayer(library.recordRecentlyPlayed, handleStopAfterTrackCompleted, {
    isSuggestedLess: library.isSuggestedLess,
    fallbackTracksRef,
    cloudHealth,
    pageContext: currentPageContext,
    onAutoRecovered: (msg) => showToast(msg),
    onPlaybackUnrecoverable: () =>
      showToast(lang === 'en' ? 'Audio unavailable for this track' : 'ไม่พบไฟล์เสียงของเพลงนี้'),
  });
  const isVisible = usePageVisibility();
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const updater = useAppUpdater();

  const handleOpenTrackMenu = useCallback((track: TrackItem, anchor?: { x: number; y: number }) => {
    setContextMenuTarget({ track, anchor: anchor || null });
  }, []);

  const handlePlayNext = useCallback(
    (track: TrackItem) => {
      player.playNext(track);
      showToast(
        lang === 'en' ? `Playing "${track.title}" next` : `จะเล่น "${track.title}" เป็นเพลงถัดไป`
      );
    },
    [player, showToast, lang]
  );

  const handleToggleLibrary = useCallback(
    (track: TrackItem) => {
      const added = library.toggleLibraryTrack(track);
      showToast(
        added
          ? lang === 'en'
            ? `Added "${track.title}" to Library`
            : `เพิ่ม "${track.title}" ลงคลังเพลงแล้ว`
          : lang === 'en'
          ? `Removed "${track.title}" from Library`
          : `นำ "${track.title}" ออกจากคลังเพลงแล้ว`
      );
    },
    [library, showToast, lang]
  );

  const handleShareSong = useCallback(
    async (track: TrackItem) => {
      const text = `${track.title} — ${track.artist}`;
      const shareUrl = typeof window !== 'undefined' ? window.location.origin : '';
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          await navigator.share({
            title: track.title,
            text,
            url: shareUrl || undefined,
          });
          return;
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') return;
        }
      }
      try {
        await navigator.clipboard.writeText(shareUrl ? `${text}\n${shareUrl}` : text);
        showToast(lang === 'en' ? 'Song info copied to clipboard' : 'คัดลอกลิงก์และชื่อเพลงแล้ว');
      } catch {
        showToast(text);
      }
    },
    [showToast, lang]
  );

  const handleCreateStation = useCallback(
    (track: TrackItem) => {
      showToast(
        lang === 'en'
          ? `Creating station similar to ${track.title}...`
          : `กำลังสร้างสถานีเพลงแนวเดียวกับ "${track.title}"...`
      );
      void player.startStation(track);
    },
    [player, showToast, lang]
  );

  const handleToggleSuggestLess = useCallback(
    (track: TrackItem) => {
      const hidden = library.toggleSuggestLess(track);
      showToast(
        hidden
          ? lang === 'en'
            ? `We'll suggest less like "${track.title}"`
            : `จะลดการแนะนำเพลงแนว "${track.artist}" และเพลงนี้ลง`
          : lang === 'en'
          ? 'Removed from Suggest Less'
          : 'ยกเลิกการลดการแนะนำแล้ว'
      );
    },
    [library, showToast, lang]
  );

  const mainRef = useRef<HTMLElement | null>(null);
  const [selectedArtistArtwork, setSelectedArtistArtwork] = useState<string | null>(null);
  const [isFullPlayerOpen, setIsFullPlayerOpen] = useState(false);

  useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
  }, [activeTab, selectedArtistName]);

  const [batterySaver, setBatterySaver] = useState<boolean>(() => readBoolPref(BATTERY_SAVER_KEY, false));
  const [performanceMode, setPerformanceMode] = useState<PerformancePreference>(() => {
    try {
      const saved = localStorage.getItem(PERFORMANCE_MODE_KEY);
      if (saved === 'auto' || saved === 'high' || saved === 'balanced' || saved === 'lite') return saved;
    } catch {
      // ignore
    }
    return 'auto';
  });
  const devicePerformance = useMemo(() => detectDevicePerformance(), []);
  const effectivePerformanceTier = resolveEffectivePerformanceTier(
    performanceMode,
    batterySaver,
    devicePerformance
  );

  const [dynamicThemeEnabled, setDynamicThemeEnabled] = useState<boolean>(() => readBoolPref(DYNAMIC_THEME_KEY, true));
  const [lyricNeonGlow, setLyricNeonGlow] = useState<boolean>(() => readBoolPref(LYRIC_NEON_KEY, true));
  const [showHomeRecents, setShowHomeRecents] = useState<boolean>(() => readBoolPref(SHOW_RECENTS_KEY, true));
  const [showHomeArtists, setShowHomeArtists] = useState<boolean>(() => readBoolPref(SHOW_ARTISTS_KEY, true));

  const [animationLevel, setAnimationLevel] = useState<AnimationLevel>(() => {
    try {
      const saved = localStorage.getItem(ANIMATION_LEVEL_KEY);
      if (saved === 'rich' || saved === 'smooth' || saved === 'minimal') return saved;
    } catch {
      // ignore
    }
    return 'rich';
  });

  const [lyricSize, setLyricSize] = useState<LyricTextSize>(() => {
    try {
      const saved = localStorage.getItem(LYRIC_SIZE_KEY);
      if (saved === 'small' || saved === 'medium' || saved === 'large') return saved;
    } catch {
      // ignore
    }
    return 'medium';
  });

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Persist user preferences
  useEffect(() => {
    try {
      localStorage.setItem(BATTERY_SAVER_KEY, String(batterySaver));
      localStorage.setItem(PERFORMANCE_MODE_KEY, performanceMode);
      localStorage.setItem(LYRIC_SIZE_KEY, lyricSize);
      localStorage.setItem(ANIMATION_LEVEL_KEY, animationLevel);
      localStorage.setItem(DYNAMIC_THEME_KEY, String(dynamicThemeEnabled));
      localStorage.setItem(LYRIC_NEON_KEY, String(lyricNeonGlow));
      localStorage.setItem(SHOW_RECENTS_KEY, String(showHomeRecents));
      localStorage.setItem(SHOW_ARTISTS_KEY, String(showHomeArtists));
    } catch {
      // ignore
    }
  }, [
    batterySaver,
    performanceMode,
    lyricSize,
    animationLevel,
    dynamicThemeEnabled,
    lyricNeonGlow,
    showHomeRecents,
    showHomeArtists,
  ]);

  // Global Sleep Timer Countdown
  useEffect(() => {
    if (sleepTimerMode !== '15' && sleepTimerMode !== '30' && sleepTimerMode !== '60') {
      return;
    }
    const id = window.setInterval(() => {
      setSleepRemainingSec((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          window.clearInterval(id);
          player.sleepFadeOutAndPause();
          setSleepTimerMode('off');
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [sleepTimerMode, player]);

  // Close anchored timer menu on outside click
  useEffect(() => {
    if (!isTimerMenuOpen) return;
    const close = () => setIsTimerMenuOpen(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [isTimerMenuOpen]);

  const handleSelectSleepTimer = useCallback(
    (mode: SleepTimerMode) => {
      setSleepTimerMode(mode);
      player.setStopAfterCurrent(mode === 'end_of_track');
      if (mode === '15' || mode === '30' || mode === '60') {
        setSleepRemainingSec(Number(mode) * 60);
      } else {
        setSleepRemainingSec(null);
      }
      setIsTimerMenuOpen(false);
    },
    [player]
  );

  const handleResetAllSettings = useCallback(() => {
    setBatterySaver(false);
    setPerformanceMode('auto');
    setAnimationLevel('rich');
    setDynamicThemeEnabled(true);
    setLyricSize('medium');
    setLyricNeonGlow(true);
    setShowHomeRecents(true);
    setShowHomeArtists(true);
    onChangeThemeMode('dark');
    player.setCrossfadeEnabled(true);
    player.setAutoMixStyle('crossfade');
    player.setAutoplay(true);
    player.setShuffle(false);
    player.setVolume(0.9);
    library.updateAccount({ accentColor: '#f43f5e' });
    handleSelectSleepTimer('off');
  }, [player, library, handleSelectSleepTimer, onChangeThemeMode]);

  // Fetch Listen Now & Featured Artists when language changes (cached per language)
  useEffect(() => {
    const cached = homeResponseCache.get(lang);
    if (cached) {
      setHomeData(cached);
      setIsHomeLoading(false);
      return;
    }

    let cancelled = false;
    setIsHomeLoading(true);
    (async () => {
      try {
        let payload: HomePayload | null = null;
        try {
          const res = await fetch(`/api/home?lang=${lang}`);
          if (res.ok) {
            const data = await res.json();
            payload = {
              playlists: Array.isArray(data.playlists) ? data.playlists : [],
              artists: Array.isArray(data.artists) ? data.artists : [],
              featuredTracks: Array.isArray(data.featuredTracks) ? data.featuredTracks : [],
              calmTracks: Array.isArray(data.calmTracks) ? data.calmTracks : [],
            };
          }
        } catch {
          payload = null;
        }

        if (!payload || payload.playlists.length === 0 || payload.artists.length === 0) {
          const clientHome = await fetchHomeCatalogClient(lang);
          payload = {
            playlists: payload?.playlists.length ? payload.playlists : clientHome.playlists,
            artists: payload?.artists.length ? payload.artists : clientHome.artists,
            featuredTracks: payload?.featuredTracks.length
              ? payload.featuredTracks
              : clientHome.featuredTracks,
            calmTracks: payload?.calmTracks.length ? payload.calmTracks : clientHome.calmTracks,
          };
        }

        homeResponseCache.set(lang, payload);
        if (!cancelled) {
          setHomeData(payload);
        }
      } catch {
        // offline or unavailable
      } finally {
        if (!cancelled) setIsHomeLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [lang]);

  // Online / Offline listener
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Desktop keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        player.togglePlay();
      } else if (e.code === 'Escape') {
        if (isTimerMenuOpen) {
          setIsTimerMenuOpen(false);
        } else if (isFullPlayerOpen) {
          setIsFullPlayerOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [player, isFullPlayerOpen, isTimerMenuOpen]);

  const handleOpenArtist = useCallback(
    (name: string, preferredArtwork?: string, artistId?: string) => {
      const cleanName = (name || '').trim();
      if (!cleanName) {
        console.warn('[ArtistProfile] Ignored empty artist click');
        return;
      }
      const pinned = getPinnedArtistPortrait(cleanName);
      const normalized = cleanName.toLowerCase();
      const matched = homeData.artists.find((a) => a.name.trim().toLowerCase() === normalized);
      const resolvedId = artistId?.trim() || matched?.id || null;
      console.info('[ArtistProfile] Opening artist:', {
        artistName: cleanName,
        artistId: resolvedId,
      });
      setSelectedArtistArtwork(pinned || preferredArtwork || matched?.artwork || null);
      setSelectedArtistName(cleanName);
      setSelectedArtistId(resolvedId);
      setActiveTab('artists');
      if (typeof window !== 'undefined') {
        const nextHash = `#/artist/${encodeURIComponent(cleanName)}${
          resolvedId ? `?id=${encodeURIComponent(resolvedId)}` : ''
        }`;
        if (window.location.hash !== nextHash) window.location.hash = nextHash;
      }
    },
    [homeData.artists]
  );

  const handleNavigateTab = useCallback((tab: AppTab) => {
    setActiveTab(tab);
    if (tab !== 'artists') {
      setSelectedArtistName(null);
      setSelectedArtistId(null);
      setSelectedArtistArtwork(null);
    }
    if (typeof window !== 'undefined') {
      const nextHash = `#/${tab}`;
      if (window.location.hash !== nextHash) window.location.hash = nextHash;
    }
  }, []);

  const handleBrowseSearch = useCallback(() => handleNavigateTab('browse'), [handleNavigateTab]);
  const handleSeeAllArtists = useCallback(() => handleNavigateTab('artists'), [handleNavigateTab]);

  const handleSelectArtist = useCallback((name: string | null, art?: string, artistId?: string) => {
    const cleanName = name ? name.trim() : null;
    const resolvedId = artistId?.trim() || null;
    if (cleanName) {
      console.info('[ArtistProfile] Selected artist:', { artistName: cleanName, artistId: resolvedId });
    }
    setSelectedArtistName(cleanName);
    setSelectedArtistId(cleanName ? resolvedId : null);
    setSelectedArtistArtwork(art || null);
    if (typeof window !== 'undefined') {
      const nextHash = cleanName
        ? `#/artist/${encodeURIComponent(cleanName)}${resolvedId ? `?id=${encodeURIComponent(resolvedId)}` : ''}`
        : '#/artists';
      if (window.location.hash !== nextHash) window.location.hash = nextHash;
    }
  }, []);

  const handleShuffleTracks = useCallback(
    (tracks: TrackItem[]) => {
      if (!tracks.length) return;
      player.setShuffle(true);
      const shuffled = [...tracks].sort(() => Math.random() - 0.5);
      player.playTrack(shuffled[0], shuffled);
    },
    [player]
  );

  const handleOpenFullPlayer = useCallback(() => setIsFullPlayerOpen(true), []);
  const handleNextTrack = useCallback(() => void player.nextTrack(true), [player]);

  const navItems: Array<{ id: AppTab; label: string; icon: React.ReactNode }> = useMemo(
    () => [
      { id: 'listen', label: t('navHome'), icon: <Home size={20} /> },
      { id: 'browse', label: t('navSearch'), icon: <Search size={20} /> },
      { id: 'artists', label: t('navArtists'), icon: <Mic2 size={20} /> },
      { id: 'library', label: t('navLibrary'), icon: <FolderHeart size={20} /> },
      { id: 'settings', label: t('navSettings'), icon: <Settings size={20} /> },
      { id: 'account', label: t('navAccount'), icon: <User size={20} /> },
    ],
    [t]
  );

  const desktopTopNav: Array<{ id: AppTab; label: string }> = [
    { id: 'listen', label: t('navHome') },
    { id: 'browse', label: t('navSearch') },
    { id: 'artists', label: t('navArtists') },
    { id: 'library', label: t('navLibrary') },
    { id: 'settings', label: t('navSettings') },
  ];

  const { currentTrack } = player;

  useEffect(() => {
    if (!discordRpcEnabled || !currentTrack) {
      void clearDiscordRpcActivity();
      return;
    }
    const elapsedSec = player.activeAudioRef.current?.currentTime || 0;
    const startTimestamp = player.isPlaying
      ? Date.now() - Math.floor(elapsedSec * 1000)
      : undefined;
    void updateDiscordRpcActivity({
      title: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album,
      isPlaying: player.isPlaying,
      startTimestamp,
    });
  }, [discordRpcEnabled, currentTrack, player.isPlaying, player.activeAudioRef]);

  const fallbackAccent = library.account.accentColor || '#f43f5e';
  const dynamicTheme = useTrackAccentColor(
    dynamicThemeEnabled ? currentTrack?.artwork : undefined,
    fallbackAccent,
    batterySaver
  );
  const accentColor = dynamicThemeEnabled ? dynamicTheme.hex : fallbackAccent;
  const hasActiveSleepTimer = sleepTimerMode !== 'off';
  const isDark = themeMode === 'dark';

  return (
    <div
      className={`relative flex h-dvh w-full flex-col overflow-hidden text-zinc-900 dark:text-white select-none transition-colors duration-500 ${
        isDesktopRounded
          ? 'rounded-2xl overflow-hidden border border-zinc-900/12 dark:border-white/[0.12] shadow-[0_12px_40px_rgba(0,0,0,0.45)]'
          : ''
      } ${
        batterySaver && isDark ? 'bg-black' : 'bg-[#f5f6f8] dark:bg-[#09090c]'
      } ${animationLevel === 'minimal' || isMvPlaying ? 'motion-minimal' : ''}`}
      style={
        !batterySaver && !isMvPlaying && currentTrack
          ? {
              backgroundImage: `radial-gradient(ellipse 90% 42% at 50% -8%, rgba(${dynamicTheme.rgb}, ${
                isDark ? '0.20' : '0.13'
              }) 0%, rgba(${dynamicTheme.rgb}, ${isDark ? '0.05' : '0.03'}) 48%, transparent 78%)`,
            }
          : undefined
      }
    >
      {/* Blended Frameless Desktop Window Controls Overlay */}
      <DesktopTitlebar accentColor={accentColor} isFullPlayerOpen={isFullPlayerOpen} />

      {/* Clean Modern Responsive Top Header — Seamless Gradient Dissolve (Zero Divider Line) */}
      <header
        className={`${
          isViewingArtistProfile
            ? 'dark absolute top-0 inset-x-0 z-30'
            : 'relative z-20'
        } flex shrink-0 items-center justify-between gap-2 sm:gap-3 px-4 sm:px-6 lg:px-10 ${
          isDesktopWin ? 'pt-9' : 'pt-safe'
        } pb-3 transition-colors duration-300`}
      >
        {/* Seamless gradient scrim masked smoothly downward — never clips dropdowns or active lines */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 top-0 -bottom-4 -z-10 ${
            isViewingArtistProfile
              ? 'bg-gradient-to-b from-black/65 via-black/30 to-transparent'
              : 'bg-gradient-to-b from-[#f5f6f8]/95 via-[#f5f6f8]/65 to-transparent dark:from-[#09090c]/92 dark:via-[#09090c]/58 dark:to-transparent'
          }`}
          style={{
            maskImage: 'linear-gradient(to bottom, black 60%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(to bottom, black 60%, transparent 100%)',
          }}
        />
        <button
          type="button"
          onClick={() => handleNavigateTab('listen')}
          className="flex items-center gap-2.5 text-left focus:outline-none whitespace-nowrap shrink-0"
          aria-label={t('brand')}
        >
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 rounded-full transition-colors duration-500"
            style={{
              backgroundColor: accentColor,
              boxShadow: batterySaver ? undefined : `0 0 12px rgba(${dynamicTheme.rgb}, 0.75)`,
            }}
          />
          <span className="font-display text-lg sm:text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
            {t('brand')}
          </span>
        </button>

        {/* Center: Clean Inline Navigation Links (md+) */}
        <nav aria-label="Main Navigation" className="hidden md:flex items-center gap-1 lg:gap-2">
          {desktopTopNav.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigateTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative px-3.5 py-2 text-sm font-medium rounded-full transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'text-zinc-950 dark:text-white bg-zinc-200/75 dark:bg-white/[0.08]'
                    : 'text-zinc-600 dark:text-white/60 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-200/50 dark:hover:bg-white/[0.04]'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-4 bottom-0.5 h-[2px] rounded-full"
                    style={{ backgroundColor: accentColor }}
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Right: Quick Search, TH/EN Toggle, Dark/Light Toggle, Sleep Timer Popover, Battery, Account */}
        <div className="flex items-center gap-1.5 shrink-0">
          {!isOnline && (
            <span className="flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-300 mr-1">
              <WifiOff size={14} />
              <span className="hidden sm:inline">Offline</span>
            </span>
          )}

          {/* Language Toggle TH / EN */}
          <button
            type="button"
            onClick={() => setLang(lang === 'th' ? 'en' : 'th')}
            aria-label="Switch Language TH / EN"
            title={lang === 'th' ? 'เปลี่ยนเป็นภาษาอังกฤษ' : 'Switch to Thai'}
            className="tactile-btn inline-flex h-9 items-center justify-center rounded-full px-2.5 text-[11px] font-bold tracking-wide border border-zinc-200 dark:border-white/[0.09] bg-white dark:bg-white/[0.05] text-zinc-800 dark:text-white/85 hover:bg-zinc-100 dark:hover:bg-white/[0.12] shadow-sm dark:shadow-none"
          >
            {lang === 'th' ? 'TH' : 'EN'}
          </button>

          {/* Dark / Light Theme Toggle */}
          <button
            type="button"
            onClick={() => onChangeThemeMode(isDark ? 'light' : 'dark')}
            aria-label={isDark ? t('themeLight') : t('themeDark')}
            title={isDark ? t('themeLight') : t('themeDark')}
            className="tactile-btn flex h-9 w-9 items-center justify-center rounded-full border border-zinc-200 dark:border-white/[0.09] bg-white dark:bg-white/[0.05] text-zinc-800 dark:text-white/85 hover:bg-zinc-100 dark:hover:bg-white/[0.12] shadow-sm dark:shadow-none"
          >
            {isDark ? <Sun size={15} /> : <Moon size={15} />}
          </button>

          {/* Sleep Timer Anchored Popover Button (No Fullscreen Sleep Mode) */}
          <div className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsTimerMenuOpen((v) => !v);
              }}
              aria-label={t('sleepTimer')}
              aria-expanded={isTimerMenuOpen}
              title={t('sleepTimer')}
              className={`tactile-btn inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold border transition-colors whitespace-nowrap shadow-sm dark:shadow-none ${
                hasActiveSleepTimer
                  ? 'bg-rose-500/15 text-rose-600 dark:text-rose-200 border-rose-500/40'
                  : 'bg-white dark:bg-white/[0.05] text-zinc-700 dark:text-white/80 border-zinc-200 dark:border-white/[0.09] hover:bg-zinc-100 dark:hover:bg-white/[0.12]'
              }`}
            >
              <Timer size={15} className={hasActiveSleepTimer ? 'text-rose-500 dark:text-rose-300' : ''} />
              {hasActiveSleepTimer && (
                <span className="font-mono-tabular">
                  {sleepTimerMode === 'end_of_track'
                    ? t('sleepTimerEnd')
                    : sleepRemainingSec !== null
                    ? formatCompactTimer(sleepRemainingSec, lang)
                    : ''}
                </span>
              )}
            </button>

            {isTimerMenuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="animate-popover-in absolute right-0 top-11 z-40 w-52 overflow-hidden rounded-2xl bg-white dark:bg-[#121215] border border-zinc-200 dark:border-white/10 p-1.5 shadow-2xl"
              >
                <p className="px-2.5 py-1.5 text-[11px] font-semibold text-zinc-500 dark:text-white/55">
                  {t('sleepTimer')}
                </p>
                {(
                  [
                    { id: 'off', label: t('sleepTimerOff') },
                    { id: '15', label: t('sleepTimer15') },
                    { id: '30', label: t('sleepTimer30') },
                    { id: '60', label: t('sleepTimer60') },
                    { id: 'end_of_track', label: t('sleepTimerEnd') },
                  ] as Array<{ id: SleepTimerMode; label: string }>
                ).map((opt) => {
                  const active = sleepTimerMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectSleepTimer(opt.id)}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors ${
                        active
                          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 font-semibold'
                          : 'text-zinc-800 dark:text-white/85 hover:bg-zinc-100 dark:hover:bg-white/10'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {active && <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => handleNavigateTab('browse')}
            aria-label={t('navSearch')}
            title={t('navSearch')}
            className={`hidden sm:flex tactile-btn h-9 w-9 items-center justify-center rounded-full border transition-colors shadow-sm dark:shadow-none ${
              activeTab === 'browse'
                ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-white/14 dark:border-white/20'
                : 'bg-white dark:bg-white/[0.05] border-zinc-200 dark:border-white/[0.09] text-zinc-700 dark:text-white/75 hover:bg-zinc-100 dark:hover:bg-white/[0.12]'
            }`}
          >
            <Search size={15} />
          </button>

          <button
            type="button"
            onClick={() => setBatterySaver((b) => !b)}
            aria-label={t('batterySaver')}
            aria-pressed={batterySaver}
            title={t('batterySaver')}
            className={`hidden sm:inline-flex tactile-btn h-9 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold border transition-colors whitespace-nowrap shadow-sm dark:shadow-none ${
              batterySaver
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                : 'bg-white dark:bg-white/[0.05] text-zinc-700 dark:text-white/70 border-zinc-200 dark:border-white/[0.09] hover:bg-zinc-100 dark:hover:bg-white/[0.12]'
            }`}
          >
            <BatteryCharging size={15} />
          </button>

          <button
            type="button"
            onClick={() => handleNavigateTab('account')}
            aria-label={t('navAccount')}
            title={t('navAccount')}
            className={`hidden md:flex h-9 w-9 items-center justify-center rounded-full border transition-colors shadow-sm dark:shadow-none ${
              activeTab === 'account'
                ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-white/14 dark:border-white/20'
                : 'bg-white dark:bg-white/[0.05] border-zinc-200 dark:border-white/[0.09] text-zinc-700 dark:text-white/70 hover:bg-zinc-100 dark:hover:bg-white/[0.12]'
            }`}
          >
            <User size={15} />
          </button>

          <button
            type="button"
            onClick={() => setIsProfileOpen(true)}
            aria-label={lang === 'en' ? 'My Profile' : 'โปรไฟล์ของฉัน'}
            title={lang === 'en' ? 'My Profile' : 'โปรไฟล์ของฉัน'}
            className="tactile-btn flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 shadow-sm dark:shadow-none transition-transform hover:scale-105 bg-zinc-900 dark:bg-[#1a1a24] text-xs font-bold text-white"
            style={{ borderColor: library.account.accentColor || '#f43f5e' }}
          >
            {customAvatarUrl ? (
              <img
                src={customAvatarUrl}
                alt={library.account.displayName || 'Profile'}
                className="h-full w-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              (library.account.displayName || 'H').trim().charAt(0).toUpperCase() || 'H'
            )}
          </button>
        </div>
      </header>

      {/* Scrollable Main Content */}
      <main
        ref={mainRef}
        className={`no-scrollbar flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 sm:px-6 lg:px-10 ${
          isViewingArtistProfile ? 'pt-0' : 'pt-5'
        } pb-0`}
      >
        {!isOnline && (
          <div className="mb-4 flex items-center gap-2 rounded-2xl bg-white dark:bg-[#121215] border border-zinc-200 dark:border-white/10 px-3.5 py-2 text-xs text-zinc-800 dark:text-white/85">
            <WifiOff size={14} className="text-amber-500 dark:text-amber-400 shrink-0" />
            <span>{t('offlineNotice')}</span>
          </div>
        )}

        {(updater.justUpdatedVersion || (updater.updateAvailable && !updater.bannerDismissed)) &&
          typeof document !== 'undefined' &&
          createPortal(
            <div className="pointer-events-none fixed top-3 left-1/2 -translate-x-1/2 z-[9999] flex w-[min(92vw,540px)] flex-col gap-2">
              {updater.justUpdatedVersion && (
                <div className="pointer-events-auto animate-popover-in flex items-center justify-between gap-3 rounded-2xl bg-white dark:bg-[#121215] border border-emerald-500/40 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-200 shadow-2xl">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CheckCircle2 size={15} className="shrink-0 text-emerald-500" />
                    <span className="font-medium truncate">
                      {lang === 'en'
                        ? `Updated to Heaven Music v${updater.justUpdatedVersion} successfully.`
                        : `อัปเดตเป็น Heaven Music เวอร์ชัน v${updater.justUpdatedVersion} เรียบร้อยแล้ว`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={updater.clearJustUpdated}
                    aria-label="Dismiss updated notification"
                    className="flex h-7 w-7 items-center justify-center rounded-full text-emerald-600/70 dark:text-emerald-200/70 hover:text-emerald-900 dark:hover:text-white"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              {updater.updateAvailable && !updater.bannerDismissed && (
                <div className="pointer-events-auto animate-popover-in flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white dark:bg-[#121215] border border-rose-500/40 px-4 py-2.5 text-xs shadow-2xl">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Sparkles size={15} className="shrink-0 text-rose-500" />
                    <span className="font-medium text-zinc-900 dark:text-white truncate">
                      {lang === 'en'
                        ? `A new version of Heaven Music (${updater.remoteVersion ? `v${updater.remoteVersion}` : 'Latest'}) is ready.`
                        : `พบเวอร์ชันใหม่ของ Heaven Music (${updater.remoteVersion ? `v${updater.remoteVersion}` : 'ล่าสุด'}) พร้อมใช้งานแล้ว`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void updater.applyUpdate()}
                      disabled={updater.status === 'updating'}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-rose-500 px-3.5 text-xs font-semibold text-white hover:bg-rose-600 transition-colors"
                    >
                      <Download size={13} />
                      <span>
                        {updater.status === 'updating'
                          ? lang === 'en'
                            ? 'Updating...'
                            : 'กำลังอัปเดต...'
                          : lang === 'en'
                          ? 'Update Now'
                          : 'อัปเดตเลย'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={updater.dismissBanner}
                      aria-label="Dismiss update notification"
                      className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>,
            document.body
          )}

        <TabTransitionShell
          key={activeTab}
          animate={!batterySaver && animationLevel !== 'minimal'}
        >
          {activeTab === 'listen' && (
            <ListenNowView
              playlists={homeData.playlists}
              artists={homeData.artists}
              recentlyPlayed={library.recentlyPlayed}
              featuredTracks={homeData.featuredTracks}
              calmTracks={homeData.calmTracks}
              isLoading={isHomeLoading}
              batterySaver={batterySaver}
              animationLevel={animationLevel}
              showRecents={showHomeRecents}
              showArtists={showHomeArtists}
              currentTrackId={currentTrack?.id}
              isPlaying={player.isPlaying}
              isFavorite={library.isFavorite}
              isOffline={library.isOfflineSaved}
              isSuggestedLess={library.isSuggestedLess}
              downloadingIds={library.downloadingIds}
              onPlayTrack={player.playTrack}
              onAddToQueue={player.addToQueue}
              onToggleFavorite={library.toggleFavorite}
              onToggleOffline={library.toggleOfflineSave}
              onArtistClick={handleOpenArtist}
              onOpenTrackMenu={handleOpenTrackMenu}
              onBrowseSearch={handleBrowseSearch}
              onSeeAllArtists={handleSeeAllArtists}
            />
          )}

          {activeTab === 'browse' && (
            <BrowseView
              batterySaver={batterySaver}
              currentTrackId={currentTrack?.id}
              isPlaying={player.isPlaying}
              isFavorite={library.isFavorite}
              isOffline={library.isOfflineSaved}
              isSuggestedLess={library.isSuggestedLess}
              downloadingIds={library.downloadingIds}
              searchHistory={library.searchHistory}
              onRecordSearch={library.addSearchHistory}
              onRemoveSearchItem={library.removeSearchHistoryItem}
              onClearSearchHistory={library.clearSearchHistory}
              onPlayTrack={player.playTrack}
              onAddToQueue={player.addToQueue}
              onToggleFavorite={library.toggleFavorite}
              onToggleOffline={library.toggleOfflineSave}
              onArtistClick={handleOpenArtist}
              onOpenTrackMenu={handleOpenTrackMenu}
            />
          )}

          {activeTab === 'artists' && (
            <ArtistsView
              artists={homeData.artists}
              featuredTracks={homeData.featuredTracks}
              libraryTracks={[
                ...library.favorites,
                ...library.recentlyPlayed,
                ...library.playlists.flatMap((pl) => pl.tracks || []),
              ]}
              selectedArtistName={selectedArtistName}
              selectedArtistId={selectedArtistId}
              lockedArtistArtwork={selectedArtistArtwork}
              batterySaver={batterySaver}
              animationLevel={animationLevel}
              performanceTier={effectivePerformanceTier}
              onSelectArtist={handleSelectArtist}
              onMvOpenChange={setIsMvPlaying}
              currentTrackId={currentTrack?.id}
              isPlaying={player.isPlaying}
              isFavorite={library.isFavorite}
              isOffline={library.isOfflineSaved}
              downloadingIds={library.downloadingIds}
              onPlayTrack={player.playTrack}
              onShuffleTracks={handleShuffleTracks}
              onAddToQueue={player.addToQueue}
              onToggleFavorite={library.toggleFavorite}
              onToggleOffline={library.toggleOfflineSave}
              onOpenTrackMenu={handleOpenTrackMenu}
            />
          )}

          {activeTab === 'library' && (
            <LibraryView
              playlists={library.playlists}
              favorites={library.favorites}
              libraryTracks={library.libraryTracks}
              offlineTracks={library.offlineTracks}
              recommendedSeedPool={allHomeTracks}
              currentTrackId={currentTrack?.id}
              isPlaying={player.isPlaying}
              isFavorite={library.isFavorite}
              isOffline={library.isOfflineSaved}
              isSuggestedLess={library.isSuggestedLess}
              downloadingIds={library.downloadingIds}
              onCreatePlaylist={library.createPlaylist}
              onUpdatePlaylist={library.updatePlaylist}
              onImportPlaylist={library.importPlaylist}
              onDeletePlaylist={library.deletePlaylist}
              onAddTrackToPlaylist={library.addTrackToPlaylist}
              onRemoveTrackFromPlaylist={library.removeTrackFromPlaylist}
              onReorderPlaylistTracks={library.reorderPlaylistTracks}
              onToggleLibraryTrack={handleToggleLibrary}
              onPlayTrack={player.playTrack}
              onAddToQueue={player.addToQueue}
              onToggleFavorite={library.toggleFavorite}
              onToggleOffline={library.toggleOfflineSave}
              onArtistClick={handleOpenArtist}
              onOpenTrackMenu={handleOpenTrackMenu}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              themeMode={themeMode}
              onChangeThemeMode={onChangeThemeMode}
              batterySaver={batterySaver}
              onToggleBatterySaver={() => setBatterySaver((b) => !b)}
              performanceMode={performanceMode}
              onChangePerformanceMode={setPerformanceMode}
              effectivePerformanceTier={effectivePerformanceTier}
              devicePerformance={devicePerformance}
              animationLevel={animationLevel}
              onChangeAnimationLevel={setAnimationLevel}
              dynamicThemeEnabled={dynamicThemeEnabled}
              onToggleDynamicTheme={() => setDynamicThemeEnabled((d) => !d)}
              customAccentColor={fallbackAccent}
              onChangeCustomAccentColor={(hex) => library.updateAccount({ accentColor: hex })}
              lyricSize={lyricSize}
              onChangeLyricSize={setLyricSize}
              lyricNeonGlow={lyricNeonGlow}
              onToggleLyricNeonGlow={() => setLyricNeonGlow((g) => !g)}
              crossfadeEnabled={player.crossfadeEnabled}
              onToggleCrossfade={() => player.setCrossfadeEnabled((c) => !c)}
              autoMixStyle={player.autoMixStyle}
              onChangeAutoMixStyle={player.setAutoMixStyle}
              volume={player.volume}
              onVolumeChange={player.setVolume}
              autoplay={player.autoplay}
              onToggleAutoplay={() => player.setAutoplay((a) => !a)}
              shuffle={player.shuffle}
              onToggleShuffle={() => player.setShuffle((s) => !s)}
              repeat={player.repeat}
              onCycleRepeat={player.cycleRepeat}
              sleepTimerMode={sleepTimerMode}
              onSelectSleepTimer={handleSelectSleepTimer}
              showHomeRecents={showHomeRecents}
              onToggleShowHomeRecents={() => setShowHomeRecents((v) => !v)}
              showHomeArtists={showHomeArtists}
              onToggleShowHomeArtists={() => setShowHomeArtists((v) => !v)}
              offlineCount={library.offlineTracks.length}
              onClearOfflineCache={library.clearAllOfflineCache}
              historyCount={library.recentlyPlayed.length}
              onClearHistory={library.clearRecentlyPlayed}
              onResetAllSettings={handleResetAllSettings}
              isInstallable={isInstallable}
              isInstalled={isInstalled}
              onInstallPWA={install}
              accentColor={accentColor}
              appVersion={updater.currentVersion}
              updateStatus={updater.status}
              updateAvailable={updater.updateAvailable}
              remoteVersion={updater.remoteVersion}
              releaseNotes={updater.releaseNotes}
              githubRepoUrl={updater.githubRepoUrl}
              onChangeGithubRepoUrl={updater.setGithubRepoUrl}
              onCheckUpdates={() => updater.checkForUpdates(true)}
              onApplyUpdate={updater.applyUpdate}
              discordRpcEnabled={discordRpcEnabled}
              onToggleDiscordRpc={() => setDiscordRpcEnabled((v) => !v)}
            />
          )}

          {activeTab === 'account' && (
            <AccountView
              account={library.account}
              onUpdateAccount={library.updateAccount}
              totalPlays={library.totalPlays}
              favoritesCount={library.favorites.length}
              playlistsCount={library.playlists.length}
              libraryCount={library.libraryTracks.length}
              offlineCount={library.offlineTracks.length}
              cloudUser={library.cloudUser}
              cloudLoading={library.cloudLoading}
              cloudSyncing={library.cloudSyncing}
              cloudLastSyncedAt={library.cloudLastSyncedAt}
              cloudError={library.cloudError}
              cloudDevices={library.cloudDevices}
              cloudConfigInfo={library.cloudConfigInfo}
              onSignInGoogle={library.signInGoogle}
              onSignInWithEmail={library.signInWithEmailCloud}
              onSignOutCloud={library.signOutCloud}
              onForceCloudSync={library.forceCloudSync}
              onRevokeCloudDevice={library.revokeCloudDevice}
              onSaveCustomCloudConfig={library.saveCustomCloudConfig}
              onResetCustomCloudConfig={library.resetCloudConfig}
            />
          )}
        </TabTransitionShell>
      </main>

      {/* ================= FLOATING DOCK: COLLAPSIBLE NOW PLAYING (BOTTOM-LEFT) & MOBILE TAB MENU (BOTTOM-RIGHT) ================= */}
      <FloatingDock
        mainRef={mainRef}
        activeTab={activeTab}
        selectedArtistName={selectedArtistName}
        currentTrack={currentTrack}
        isPlaying={player.isPlaying}
        isBuffering={player.isBuffering}
        isFullPlayerOpen={isFullPlayerOpen}
        batterySaver={batterySaver}
        animationLevel={animationLevel}
        isDark={isDark}
        accentColor={accentColor}
        themeRgb={dynamicTheme.rgb}
        lang={lang}
        navItems={navItems}
        onNavigateTab={handleNavigateTab}
        onOpenFullPlayer={handleOpenFullPlayer}
        onTogglePlay={player.togglePlay}
        onNextTrack={handleNextTrack}
      />

      {/* ================= FULL PLAYER OVERLAY ================= */}
      <FullPlayerModal
        isOpen={isFullPlayerOpen}
        onClose={() => setIsFullPlayerOpen(false)}
        audioRef={player.activeAudioRef}
        queue={player.queue}
        currentIndex={player.currentIndex}
        currentTrack={currentTrack}
        artists={homeData.artists}
        isPlaying={player.isPlaying}
        isBuffering={player.isBuffering}
        isVisible={isVisible}
        duration={player.duration}
        shuffle={player.shuffle}
        repeat={player.repeat}
        autoplay={player.autoplay}
        crossfadeEnabled={player.crossfadeEnabled}
        autoMixStyle={player.autoMixStyle}
        volume={player.volume}
        batterySaver={batterySaver}
        performanceTier={effectivePerformanceTier}
        lyricSize={lyricSize}
        lyricNeonGlow={lyricNeonGlow}
        isFavorite={currentTrack ? library.isFavorite(currentTrack.id) : false}
        isOffline={currentTrack ? library.isOfflineSaved(currentTrack.id) : false}
        isDownloading={currentTrack ? library.downloadingIds.has(currentTrack.id) : false}
        playlists={library.playlists}
        sleepTimerMode={sleepTimerMode}
        sleepRemainingSec={sleepRemainingSec}
        onSelectSleepTimer={handleSelectSleepTimer}
        onTogglePlay={player.togglePlay}
        onSeek={player.seekTo}
        onNext={() => player.nextTrack(true)}
        onPrev={player.prevTrack}
        onToggleShuffle={() => player.setShuffle((s) => !s)}
        onCycleRepeat={player.cycleRepeat}
        onToggleAutoplay={() => player.setAutoplay((a) => !a)}
        onToggleCrossfade={() => player.setCrossfadeEnabled((c) => !c)}
        onChangeAutoMixStyle={player.setAutoMixStyle}
        onToggleBatterySaver={() => setBatterySaver((b) => !b)}
        onChangeLyricSize={setLyricSize}
        onVolumeChange={player.setVolume}
        onSelectQueueIndex={player.selectQueueIndex}
        onRemoveQueueIndex={player.removeFromQueue}
        onReorderQueue={player.reorderQueue}
        onToggleFavorite={() => currentTrack && library.toggleFavorite(currentTrack)}
        onToggleOffline={() => currentTrack && library.toggleOfflineSave(currentTrack)}
        onAddToPlaylist={library.addTrackToPlaylist}
        onViewArtist={handleOpenArtist}
        onDetectExplicit={player.markTrackExplicit}
      />

      {/* ================= GLOBAL TRACK CONTEXT MENU & LYRICS SHARE ================= */}
      <TrackContextMenu
        track={contextMenuTarget?.track || null}
        anchor={contextMenuTarget?.anchor || null}
        playlists={library.playlists}
        isFavorite={contextMenuTarget ? library.isFavorite(contextMenuTarget.track.id) : false}
        isInLibrary={contextMenuTarget ? library.isInLibrary(contextMenuTarget.track.id) : false}
        isSuggestedLess={
          contextMenuTarget ? library.isSuggestedLess(contextMenuTarget.track) : false
        }
        onClose={() => setContextMenuTarget(null)}
        onPlayNext={handlePlayNext}
        onAddToPlaylist={(playlistId, tr) => {
          const ok = library.addTrackToPlaylist(playlistId, tr);
          const targetPl = library.playlists.find((p) => p.id === playlistId);
          showToast(
            ok
              ? lang === 'en'
                ? `Added to "${targetPl?.name || 'Playlist'}"`
                : `เพิ่มลงใน "${targetPl?.name || 'เพลย์ลิสต์'}" แล้ว`
              : lang === 'en'
              ? 'Already in this playlist'
              : 'เพลงนี้อยู่ในเพลย์ลิสต์นี้แล้ว'
          );
        }}
        onCreatePlaylistWithTrack={(name, tr) => {
          const created = library.createPlaylist(name, tr);
          if (created) {
            showToast(
              lang === 'en'
                ? `Created "${created.name}" & added song`
                : `สร้างเพลย์ลิสต์ "${created.name}" และเพิ่มเพลงแล้ว`
            );
          }
        }}
        onToggleLibrary={handleToggleLibrary}
        onShareSong={(tr) => void handleShareSong(tr)}
        onShareLyrics={(tr) => setShareLyricsTrack(tr)}
        onCreateStation={handleCreateStation}
        onToggleFavorite={(tr) => {
          const fav = library.toggleFavorite(tr);
          showToast(
            fav
              ? lang === 'en'
                ? `Favorited "${tr.title}"`
                : `เพิ่ม "${tr.title}" ในรายการโปรดแล้ว`
              : lang === 'en'
              ? `Removed "${tr.title}" from favorites`
              : `นำ "${tr.title}" ออกจากรายการโปรดแล้ว`
          );
        }}
        onToggleSuggestLess={handleToggleSuggestLess}
      />

      <ShareLyricsModal
        track={shareLyricsTrack}
        onClose={() => setShareLyricsTrack(null)}
        onNotify={showToast}
      />

      <HelpCenterModal
        issue={helpCenterIssue}
        isRetrying={isRetryingHelpIssue}
        onClose={() => setHelpCenterIssue(null)}
        onRetryPlayback={(tr) => {
          setIsRetryingHelpIssue(true);
          void player.retryTrackWithRecovery(tr).finally(() => {
            setIsRetryingHelpIssue(false);
            setHelpCenterIssue(null);
          });
        }}
        onSkipTrack={() => void player.nextTrack(true)}
        onNotify={showToast}
      />

      <MyProfileModal
        isOpen={isProfileOpen}
        onClose={() => setIsProfileOpen(false)}
        lang={lang}
        fallbackDisplayName={library.account.displayName}
        fallbackHandle={library.account.handle}
        fallbackBio={library.account.moodNote}
        fallbackAccentColor={library.account.accentColor}
        totalPlays={library.totalPlays}
        recentlyPlayed={library.recentlyPlayed}
        favorites={library.favorites}
        playlistsCount={library.playlists.length}
        onPlayTrack={(tr) => void player.playTrack(tr)}
        onOpenAccount={() => {
          setIsProfileOpen(false);
          handleNavigateTab('account');
        }}
        onProfileSaved={(profile) => {
          setCustomAvatarUrl(profile.avatarDataUrl || '');
          library.updateAccount({
            displayName: profile.displayName || library.account.displayName,
            handle: profile.handle || library.account.handle,
            moodNote: profile.bio ?? library.account.moodNote,
            accentColor: profile.accentColor || library.account.accentColor,
          });
        }}
        onNotify={showToast}
      />

      {/* Lightweight Action Toast Notice */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="animate-popover-in pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-[99] max-w-[90vw] rounded-2xl bg-zinc-900/95 dark:bg-white/95 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white dark:text-zinc-900 shadow-2xl border border-white/10 dark:border-zinc-200 truncate"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(THEME_MODE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore
    }
    return 'dark';
  });

  const [lang, setLang] = useState<AppLanguage>(() => {
    try {
      const saved = localStorage.getItem(APP_LANG_KEY);
      if (saved === 'en' || saved === 'th') return saved;
    } catch {
      // ignore
    }
    return 'th';
  });

  useEffect(() => {
    const isDark = themeMode === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#09090c' : '#f5f6f8');
    }
    try {
      localStorage.setItem(THEME_MODE_KEY, themeMode);
    } catch {
      // ignore
    }
  }, [themeMode]);

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem(APP_LANG_KEY, lang);
    } catch {
      // ignore
    }
  }, [lang]);

  return (
    <LanguageProvider lang={lang} onChangeLang={setLang}>
      <AppContent themeMode={themeMode} onChangeThemeMode={setThemeMode} />
    </LanguageProvider>
  );
}
