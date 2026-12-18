import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, LayoutGrid, Loader2, Pause, Play, SkipForward } from 'lucide-react';
import type { AppLanguage } from '../i18n/useTranslation';
import type { AnimationLevel, AppTab, TrackItem } from '../types/music';
import { ArtworkImage } from './ArtworkImage';
import { ExplicitBadge } from './ExplicitBadge';
import { MarqueeText } from './MarqueeText';

interface FloatingDockProps {
  mainRef: React.RefObject<HTMLElement | null>;
  activeTab: AppTab;
  selectedArtistName: string | null;
  currentTrack: TrackItem | null;
  isPlaying: boolean;
  isBuffering: boolean;
  isFullPlayerOpen: boolean;
  batterySaver: boolean;
  animationLevel: AnimationLevel;
  isDark: boolean;
  accentColor: string;
  themeRgb: string;
  lang: AppLanguage;
  navItems: Array<{ id: AppTab; label: string; icon: React.ReactNode }>;
  onNavigateTab: (tab: AppTab) => void;
  onOpenFullPlayer: () => void;
  onTogglePlay: () => void;
  onNextTrack: () => void;
}

export const FloatingDock: React.FC<FloatingDockProps> = React.memo(
  ({
    mainRef,
    activeTab,
    selectedArtistName,
    currentTrack,
    isPlaying,
    isBuffering,
    isFullPlayerOpen,
    batterySaver,
    animationLevel,
    isDark,
    accentColor,
    themeRgb,
    lang,
    navItems,
    onNavigateTab,
    onOpenFullPlayer,
    onTogglePlay,
    onNextTrack,
  }) => {
    const lastScrollTopRef = useRef(0);
    const [miniPlayerHovered, setMiniPlayerHovered] = useState(false);
    const [isScrolledDown, setIsScrolledDown] = useState(false);
    const [dockFocus, setDockFocus] = useState<'auto' | 'player' | 'menu' | 'minimized'>('auto');
    const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
      typeof window !== 'undefined' ? window.innerWidth < 768 : false
    );

    useEffect(() => {
      if (typeof window === 'undefined' || !window.matchMedia) return;
      const mq = window.matchMedia('(max-width: 767px)');
      const sync = () => setIsMobileViewport(mq.matches);
      sync();
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }, []);

    useEffect(() => {
      lastScrollTopRef.current = mainRef.current?.scrollTop ?? 0;
      setIsScrolledDown(lastScrollTopRef.current > 88);
      setDockFocus('auto');
    }, [activeTab, selectedArtistName, mainRef]);

    // Isolated passive rAF scroll watcher: scrolling NEVER triggers re-renders in AppContent or views
    useEffect(() => {
      const el = mainRef.current;
      if (!el) return;
      let rafId = 0;
      const handleScroll = () => {
        if (rafId) return;
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          const st = el.scrollTop;
          const delta = st - lastScrollTopRef.current;
          lastScrollTopRef.current = st;

          if (st > 88) {
            setIsScrolledDown(true);
            if (delta > 16 && st > 132) {
              setDockFocus((prev) => (prev === 'player' || prev === 'menu' ? 'auto' : prev));
            }
          } else if (st <= 24) {
            setIsScrolledDown(false);
            setDockFocus((prev) => (prev === 'minimized' ? 'auto' : prev));
          }
        });
      };
      el.addEventListener('scroll', handleScroll, { passive: true });
      return () => {
        el.removeEventListener('scroll', handleScroll);
        if (rafId) window.cancelAnimationFrame(rafId);
      };
    }, [mainRef]);

    const hasMiniTrack = !isFullPlayerOpen && Boolean(currentTrack);
    const reduceDockMotion = batterySaver || animationLevel === 'minimal';

    const playerExpanded =
      hasMiniTrack &&
      (dockFocus === 'player'
        ? true
        : dockFocus === 'menu' || dockFocus === 'minimized'
        ? false
        : !isScrolledDown);

    const menuExpanded =
      !isFullPlayerOpen &&
      isMobileViewport &&
      (dockFocus === 'menu'
        ? true
        : dockFocus === 'player' || dockFocus === 'minimized'
        ? false
        : !isScrolledDown);

    const playerBubbleVisible = hasMiniTrack && !playerExpanded;
    const menuBubbleVisible = !isFullPlayerOpen && isMobileViewport && !menuExpanded;

    const openNowPlayingFromBubble = () => setDockFocus('player');
    const openMobileMenuFromBubble = () => setDockFocus('menu');

    const collapseNowPlaying = () => {
      if (isMobileViewport && menuExpanded) {
        setDockFocus('menu');
      } else {
        setDockFocus('minimized');
      }
    };

    const collapseMobileMenu = () => {
      if (hasMiniTrack && playerExpanded) {
        setDockFocus('player');
      } else {
        setDockFocus('minimized');
      }
    };

    return (
      <>
        {/* 1. Expanded Now Playing Bar (All Devices) */}
        {hasMiniTrack && currentTrack && (
          <div
            aria-hidden={!playerExpanded}
            className={`pointer-events-none fixed inset-x-0 bottom-[calc(max(env(safe-area-inset-bottom,0px),10px)+10px)] px-3 sm:px-5 flex justify-center ${
              dockFocus === 'player' ? 'z-40' : 'z-35'
            }`}
          >
            <div
              className={`w-full max-w-xl ${
                reduceDockMotion
                  ? ''
                  : 'transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] will-change-[transform,opacity]'
              } ${playerExpanded ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'}`}
              style={{
                transform: playerExpanded
                  ? isMobileViewport && menuExpanded
                    ? 'translate3d(0, -68px, 0) scale(1)'
                    : 'translate3d(0, 0, 0) scale(1)'
                  : 'translate3d(-24%, 20px, 0) scale(0.78)',
                transformOrigin: 'bottom left',
              }}
            >
              <div
                className="flex h-16 items-center justify-between gap-2.5 rounded-2xl bg-white/95 dark:bg-[#16161e]/95 backdrop-blur-xl px-3 shadow-2xl border transition-colors duration-500"
                style={{
                  borderColor: batterySaver
                    ? isDark
                      ? 'rgba(255,255,255,0.12)'
                      : 'rgba(0,0,0,0.1)'
                    : `rgba(${themeRgb}, 0.42)`,
                  boxShadow: batterySaver
                    ? undefined
                    : `0 18px 42px -12px rgba(0,0,0,${isDark ? '0.75' : '0.18'}), 0 0 28px -10px rgba(${themeRgb}, 0.28)`,
                }}
              >
                <button
                  type="button"
                  onClick={onOpenFullPlayer}
                  onMouseEnter={() => setMiniPlayerHovered(true)}
                  onMouseLeave={() => setMiniPlayerHovered(false)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left focus:outline-none"
                  aria-label="Open Full Player"
                >
                  <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-zinc-200 dark:bg-[#22222c]">
                    <ArtworkImage
                      src={currentTrack.artwork}
                      alt={currentTrack.title}
                      className="h-full w-full"
                      iconSize={20}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <MarqueeText
                        as="p"
                        text={currentTrack.title}
                        hovered={miniPlayerHovered}
                        disabled={batterySaver}
                        touchCycle
                        className="text-[14px] font-semibold text-zinc-900 dark:text-white"
                      />
                      {currentTrack.explicit && <ExplicitBadge />}
                    </div>
                    <p className="truncate text-xs text-zinc-500 dark:text-white/60">{currentTrack.artist}</p>
                  </div>
                </button>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={onTogglePlay}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-900 dark:text-white hover:bg-zinc-200/70 dark:hover:bg-white/10 active:scale-90 transition-transform"
                  >
                    {isBuffering ? (
                      <Loader2 size={19} className="animate-spin" style={{ color: accentColor }} />
                    ) : isPlaying ? (
                      <Pause size={20} className="fill-current" />
                    ) : (
                      <Play size={20} className="fill-current translate-x-[1px]" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={onNextTrack}
                    aria-label="Next"
                    className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-700 dark:text-white/85 hover:bg-zinc-200/70 dark:hover:bg-white/10 active:scale-90 transition-transform"
                  >
                    <SkipForward size={19} className="fill-current" />
                  </button>

                  <button
                    type="button"
                    onClick={collapseNowPlaying}
                    aria-label={lang === 'en' ? 'Minimize Now Playing' : 'ย่อแถบกำลังเล่น'}
                    title={lang === 'en' ? 'Minimize Now Playing' : 'ย่อแถบกำลังเล่น'}
                    className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-500 dark:text-white/55 hover:bg-zinc-200/70 dark:hover:bg-white/10 hover:text-zinc-900 dark:hover:text-white active:scale-90 transition-transform"
                  >
                    <ChevronDown size={17} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 2. Bottom-Left Mini Now Playing Bubble (All Devices when scrolled/collapsed) */}
        {hasMiniTrack && currentTrack && (
          <div
            className={`fixed left-3 sm:left-5 bottom-[calc(max(env(safe-area-inset-bottom,0px),10px)+10px)] z-30 ${
              reduceDockMotion
                ? ''
                : 'transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] will-change-[transform,opacity]'
            } ${playerBubbleVisible ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'}`}
            style={{
              transform: playerBubbleVisible
                ? 'translate3d(0, 0, 0) scale(1)'
                : 'translate3d(14px, 8px, 0) scale(0.68)',
            }}
          >
            <button
              type="button"
              onClick={openNowPlayingFromBubble}
              aria-label={
                lang === 'en' ? `Expand Now Playing: ${currentTrack.title}` : `เปิดแถบกำลังเล่น: ${currentTrack.title}`
              }
              title={`${currentTrack.title} · ${currentTrack.artist}`}
              className="group relative flex h-14 w-14 items-center justify-center rounded-2xl bg-white/95 dark:bg-[#16161e]/95 backdrop-blur-xl p-1 shadow-2xl border active:scale-95 transition-transform"
              style={{
                borderColor: batterySaver
                  ? isDark
                    ? 'rgba(255,255,255,0.16)'
                    : 'rgba(0,0,0,0.12)'
                  : `rgba(${themeRgb}, 0.55)`,
                boxShadow: batterySaver
                  ? undefined
                  : `0 12px 28px -8px rgba(0,0,0,${isDark ? '0.75' : '0.22'}), 0 0 22px -6px rgba(${themeRgb}, 0.45)`,
              }}
            >
              <div className="relative h-full w-full overflow-hidden rounded-xl bg-zinc-200 dark:bg-[#22222c]">
                <ArtworkImage
                  src={currentTrack.artwork}
                  alt={currentTrack.title}
                  className="h-full w-full"
                  iconSize={20}
                />
                {isPlaying && !reduceDockMotion && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-1 right-1 flex items-end gap-[2px] rounded-md bg-black/70 px-1 py-0.5 h-3.5"
                  >
                    <span className="eq-bar w-[2px] h-full rounded-full" style={{ backgroundColor: accentColor, animationDelay: '0ms' }} />
                    <span className="eq-bar w-[2px] h-full rounded-full" style={{ backgroundColor: accentColor, animationDelay: '210ms' }} />
                    <span className="eq-bar w-[2px] h-full rounded-full" style={{ backgroundColor: accentColor, animationDelay: '390ms' }} />
                  </span>
                )}
                {!isPlaying && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 flex items-center justify-center bg-black/30 text-white"
                  >
                    <Play size={16} className="fill-current translate-x-[1px]" />
                  </span>
                )}
              </div>
            </button>
          </div>
        )}

        {/* 3. Mobile Expanded Floating Tab Menu Pill Bar (< md only; md+ keeps top header nav) */}
        {!isFullPlayerOpen && (
          <div
            aria-hidden={!menuExpanded}
            className={`pointer-events-none fixed inset-x-0 bottom-[calc(max(env(safe-area-inset-bottom,0px),10px)+10px)] flex md:hidden justify-center px-3 ${
              dockFocus === 'menu' ? 'z-40' : 'z-35'
            }`}
          >
            <nav
              aria-label="Mobile Navigation"
              className={`inline-flex items-center gap-1 rounded-full bg-white/95 dark:bg-[#131319]/95 backdrop-blur-xl border border-zinc-200 dark:border-white/[0.1] px-2 py-1.5 shadow-2xl ${
                reduceDockMotion
                  ? ''
                  : 'transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] will-change-[transform,opacity]'
              } ${menuExpanded ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'}`}
              style={{
                transform: menuExpanded
                  ? 'translate3d(0, 0, 0) scale(1)'
                  : 'translate3d(28%, 18px, 0) scale(0.74)',
                transformOrigin: 'bottom right',
              }}
            >
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onNavigateTab(item.id)}
                    aria-label={item.label}
                    aria-current={active ? 'page' : undefined}
                    title={item.label}
                    className={`flex h-11 w-11 items-center justify-center rounded-full border transition-colors ${
                      active
                        ? 'border-current bg-zinc-100 dark:bg-white/[0.04]'
                        : 'border-transparent text-zinc-500 dark:text-white/50 hover:text-zinc-900 dark:hover:text-white'
                    }`}
                    style={active ? { color: accentColor, borderColor: accentColor } : undefined}
                  >
                    {item.icon}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={collapseMobileMenu}
                aria-label={lang === 'en' ? 'Collapse Menu' : 'ย่อเมนู'}
                title={lang === 'en' ? 'Collapse Menu' : 'ย่อเมนู'}
                className="flex h-11 w-9 items-center justify-center rounded-full text-zinc-400 dark:text-white/45 hover:text-zinc-900 dark:hover:text-white active:scale-90 transition-transform"
              >
                <ChevronDown size={17} />
              </button>
            </nav>
          </div>
        )}

        {/* 4. Mobile Bottom-Right Collapsed Menu Button (< md only) */}
        {!isFullPlayerOpen && (
          <div
            className={`fixed right-3 bottom-[calc(max(env(safe-area-inset-bottom,0px),10px)+10px)] flex md:hidden z-30 ${
              reduceDockMotion
                ? ''
                : 'transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] will-change-[transform,opacity]'
            } ${menuBubbleVisible ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'}`}
            style={{
              transform: menuBubbleVisible
                ? 'translate3d(0, 0, 0) scale(1)'
                : 'translate3d(-14px, 8px, 0) scale(0.68)',
            }}
          >
            <button
              type="button"
              onClick={openMobileMenuFromBubble}
              aria-label={lang === 'en' ? 'Open Navigation Menu' : 'เปิดแถบเมนู'}
              title={lang === 'en' ? 'Open Navigation Menu' : 'เปิดแถบเมนู'}
              className="relative flex h-14 w-14 items-center justify-center rounded-full bg-white/95 dark:bg-[#131319]/95 backdrop-blur-xl border border-zinc-200 dark:border-white/[0.14] text-zinc-900 dark:text-white shadow-2xl active:scale-95 transition-transform"
            >
              <LayoutGrid size={21} style={{ color: accentColor }} />
              <span
                aria-hidden="true"
                className="absolute top-2.5 right-2.5 h-2 w-2 rounded-full"
                style={{ backgroundColor: accentColor }}
              />
            </button>
          </div>
        )}
      </>
    );
  }
);

FloatingDock.displayName = 'FloatingDock';
