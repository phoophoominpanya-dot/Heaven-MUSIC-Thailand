import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Play, Radio, Sparkles } from 'lucide-react';
import { getPinnedArtistPortrait, isRevealSeen, markRevealSeen } from '../../utils/mediaCache';
import {
  getHomeGenreMoods,
  getHomeReplaySummary,
  getHomeStations,
  SLEEP_CALM_TRACKS,
  type HomeHighlightCard,
} from '../../data/homeMockCatalog';
import { useLongPressContextMenu } from '../../hooks/useLongPressContextMenu';
import { useI18n } from '../../i18n/useTranslation';
import type { AnimationLevel, ArtistSummary, MoodPlaylist, TrackItem } from '../../types/music';
import { ArtworkImage } from '../ArtworkImage';
import { ExplicitBadge } from '../ExplicitBadge';
import { MarqueeText } from '../MarqueeText';
import { TrackRow } from '../TrackRow';
import { VerifiedBadge } from '../VerifiedBadge';

interface ListenNowViewProps {
  playlists: MoodPlaylist[];
  artists: ArtistSummary[];
  recentlyPlayed: TrackItem[];
  featuredTracks: TrackItem[];
  calmTracks?: TrackItem[];
  isLoading: boolean;
  batterySaver: boolean;
  animationLevel?: AnimationLevel;
  showRecents?: boolean;
  showArtists?: boolean;
  currentTrackId?: string;
  isPlaying: boolean;
  isFavorite: (id: string) => boolean;
  isOffline: (id: string) => boolean;
  isSuggestedLess?: (track: TrackItem) => boolean;
  downloadingIds: Set<string>;
  onPlayTrack: (track: TrackItem, listContext?: TrackItem[]) => void;
  onAddToQueue: (track: TrackItem) => void;
  onToggleFavorite: (track: TrackItem) => void;
  onToggleOffline: (track: TrackItem) => void;
  onArtistClick: (artist: string, preferredArtwork?: string, artistId?: string) => void;
  onOpenTrackMenu?: (track: TrackItem, anchor?: { x: number; y: number }) => void;
  onBrowseSearch?: () => void;
  onSeeAllArtists?: () => void;
}

interface RevealSectionProps {
  children: React.ReactNode;
  reduceMotion: boolean;
  revealKey?: string;
  delayMs?: number;
  className?: string;
  ariaLabel?: string;
}

const RevealSection: React.FC<RevealSectionProps> = ({
  children,
  reduceMotion,
  revealKey,
  delayMs = 0,
  className = '',
  ariaLabel,
}) => {
  const ref = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState<boolean>(() => {
    if (reduceMotion) return true;
    if (revealKey && isRevealSeen(revealKey)) return true;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return true;
    }
    return false;
  });

  useEffect(() => {
    if (visible || reduceMotion) {
      setVisible(true);
      if (revealKey) markRevealSeen(revealKey);
      return;
    }
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      if (revealKey) markRevealSeen(revealKey);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            if (revealKey) markRevealSeen(revealKey);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.01, rootMargin: '140px 0px 140px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible, reduceMotion, revealKey]);

  return (
    <section
      ref={ref}
      aria-label={ariaLabel}
      className={className}
      style={
        reduceMotion || visible
          ? undefined
          : {
              opacity: 0,
              transform: 'translate3d(0, 14px, 0)',
              transition: `opacity 420ms cubic-bezier(0.22, 1, 0.36, 1) ${delayMs}ms, transform 460ms cubic-bezier(0.22, 1, 0.36, 1) ${delayMs}ms`,
            }
      }
    >
      {children}
    </section>
  );
};

interface CarouselRowProps {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
}

const CarouselRow: React.FC<CarouselRowProps> = ({
  title,
  subtitle,
  actionLabel,
  onAction,
  children,
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  const scrollByAmount = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(280, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  };

  return (
    <div>
      <div className="mb-3.5 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-zinc-900 dark:text-white truncate">
            {title}
          </h2>
          {subtitle && (
            <p className="mt-0.5 text-xs sm:text-sm text-zinc-600 dark:text-white/50 truncate">{subtitle}</p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="text-xs font-semibold text-rose-500 dark:text-rose-300 hover:text-rose-600 dark:hover:text-rose-200 transition-colors whitespace-nowrap px-2 py-1"
            >
              {actionLabel}
            </button>
          )}
          <div className="hidden md:flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollByAmount(-1)}
              aria-label={`Scroll ${title} left`}
              className="tactile-btn flex h-9 w-9 items-center justify-center rounded-full bg-white dark:bg-white/[0.05] border border-zinc-200 dark:border-white/[0.08] text-zinc-700 dark:text-white/70 hover:bg-zinc-100 dark:hover:bg-white/[0.12] hover:text-zinc-950 dark:hover:text-white shadow-sm dark:shadow-none"
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              onClick={() => scrollByAmount(1)}
              aria-label={`Scroll ${title} right`}
              className="tactile-btn flex h-9 w-9 items-center justify-center rounded-full bg-white dark:bg-white/[0.05] border border-zinc-200 dark:border-white/[0.08] text-zinc-700 dark:text-white/70 hover:bg-zinc-100 dark:hover:bg-white/[0.12] hover:text-zinc-950 dark:hover:text-white shadow-sm dark:shadow-none"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="no-scrollbar -mx-4 sm:-mx-6 lg:-mx-10 flex gap-3.5 sm:gap-4 overflow-x-auto px-4 sm:px-6 lg:px-10 pb-1 snap-x snap-mandatory scroll-smooth"
      >
        {children}
      </div>
    </div>
  );
};

const ListenNowViewComponent: React.FC<ListenNowViewProps> = ({
  playlists,
  artists,
  recentlyPlayed,
  featuredTracks,
  calmTracks = [],
  isLoading,
  batterySaver,
  animationLevel = 'rich',
  showRecents = true,
  showArtists = true,
  currentTrackId,
  isPlaying,
  isFavorite,
  isOffline,
  isSuggestedLess,
  downloadingIds,
  onPlayTrack,
  onAddToQueue,
  onToggleFavorite,
  onToggleOffline,
  onArtistClick,
  onOpenTrackMenu,
  onSeeAllArtists,
}) => {
  const { t, lang } = useI18n();
  const { getHandlers: getCardLongPressHandlers } = useLongPressContextMenu<TrackItem>(
    onOpenTrackMenu ? (track, anchor) => onOpenTrackMenu(track, anchor) : undefined
  );
  const reduceMotion = batterySaver || animationLevel === 'minimal';
  const richMotion = !batterySaver && animationLevel === 'rich';
  const replaySummary = useMemo(() => getHomeReplaySummary(lang), [lang]);

  const playlistById = useMemo(() => {
    const map = new Map<string, MoodPlaylist>();
    for (const pl of playlists) map.set(pl.id, pl);
    return map;
  }, [playlists]);

  const artistByName = useMemo(() => {
    const map = new Map<string, ArtistSummary>();
    for (const a of artists) map.set(a.name.trim().toLowerCase(), a);
    return map;
  }, [artists]);

  const highlightCards: HomeHighlightCard[] = useMemo(() => {
    const enCopy: Record<string, { title: string; subtitle: string }> = {
      tpop: { title: 'Thai Pop Chart Hits', subtitle: 'Top Thai pop favorites and smooth vocals' },
      energy: { title: 'Pop Replay', subtitle: 'Global chart hits and feel-good rhythms all day' },
      kpop: { title: 'K-Pop Spotlight', subtitle: 'Vibrant Korean pop with crisp production' },
      latenight: { title: 'Late Night Chill', subtitle: 'Synth-pop and mellow sounds for late nights' },
      rnb: { title: 'R&B / Soul Nights', subtitle: 'Deep grooves and smooth vocals after dark' },
      phonk: { title: 'Phonk & Night Drive', subtitle: 'Heavy basslines for night drives and electronic sets' },
    };
    return playlists
      .filter((pl) => pl.tracks.length > 0)
      .map((pl, idx) => ({
        id: `api-hl-${pl.id}`,
        eyebrow: idx === 0 ? t('featuredToday') : idx === 1 ? t('popularToday') : t('curatedPlaylist'),
        title: lang === 'en' ? enCopy[pl.id]?.title || pl.title : pl.title,
        subtitle: lang === 'en' ? enCopy[pl.id]?.subtitle || pl.subtitle : pl.subtitle,
        artwork: pl.tracks.find((tItem) => Boolean(tItem.artwork))?.artwork || '',
        accentFrom: pl.accentFrom,
        accentTo: pl.accentTo,
        tracks: pl.tracks,
      }));
  }, [playlists, t, lang]);

  const recentTracks = useMemo(() => {
    const raw =
      recentlyPlayed.length > 0
        ? recentlyPlayed.slice(0, 12)
        : featuredTracks.length > 0
        ? featuredTracks.slice(0, 10)
        : calmTracks.length > 0
        ? calmTracks
        : SLEEP_CALM_TRACKS;
    const seen = new Set<string>();
    return raw.filter((item) => {
      if (!item.id || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }, [recentlyPlayed, featuredTracks, calmTracks]);

  const hasUserHistory = recentlyPlayed.length > 0;

  const genreCards = useMemo(() => {
    return getHomeGenreMoods(lang).map((genre) => {
      const apiPl = playlistById.get(genre.playlistId);
      const tracks = apiPl && apiPl.tracks.length > 0 ? apiPl.tracks : genre.tracks;
      const realArtwork =
        apiPl?.tracks.find((item) => Boolean(item.artwork))?.artwork ||
        tracks.find((item) => Boolean(item.artwork))?.artwork ||
        '';
      return {
        ...genre,
        tracks,
        artwork: realArtwork,
      };
    });
  }, [playlistById, lang]);

  const stationCards = useMemo(() => {
    return getHomeStations(lang).map((station) => {
      const apiPl = station.playlistId ? playlistById.get(station.playlistId) : undefined;
      const artistMeta = station.artistName
        ? artistByName.get(station.artistName.toLowerCase())
        : undefined;
      const tracks = apiPl && apiPl.tracks.length > 0 ? apiPl.tracks : station.tracks;
      const realArtwork =
        artistMeta?.artwork ||
        apiPl?.tracks.find((item) => Boolean(item.artwork))?.artwork ||
        tracks.find((item) => Boolean(item.artwork))?.artwork ||
        '';
      return {
        ...station,
        tracks,
        artwork: realArtwork,
      };
    });
  }, [playlistById, artistByName, lang]);

  const featuredArtistsList: ArtistSummary[] = useMemo(() => {
    const seen = new Set<string>();
    return artists
      .filter((a) => {
        const key = a.name.trim().toLowerCase();
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((a) => {
        const pinned = getPinnedArtistPortrait(a.name);
        return pinned && a.artwork !== pinned ? { ...a, artwork: pinned } : a;
      });
  }, [artists]);

  const quickPickTracks = useMemo(() => {
    const raw =
      featuredTracks.length > 0
        ? featuredTracks
        : calmTracks.length > 0
        ? calmTracks
        : SLEEP_CALM_TRACKS;
    const seen = new Set<string>();
    return raw
      .filter((item) => {
        if (!item.id || seen.has(item.id)) return false;
        if (isSuggestedLess?.(item)) return false;
        seen.add(item.id);
        return true;
      })
      .slice(0, 10);
  }, [featuredTracks, calmTracks, isSuggestedLess]);

  const replayArtwork = useMemo(() => {
    return (
      quickPickTracks.find((item) => Boolean(item.artwork))?.artwork ||
      featuredArtistsList.find((a) => Boolean(a.artwork))?.artwork ||
      ''
    );
  }, [quickPickTracks, featuredArtistsList]);

  const leftColumnTracks = quickPickTracks.slice(0, Math.ceil(quickPickTracks.length / 2));
  const rightColumnTracks = quickPickTracks.slice(Math.ceil(quickPickTracks.length / 2));

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-10 pb-24 md:pb-16">
      {/* 1. Header & Top Featured Highlights Carousel */}
      <RevealSection reduceMotion={reduceMotion} revealKey="home:featured" ariaLabel={t('featuredToday')}>
        <div className="mb-5">
          <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-zinc-900 dark:text-white">
            {t('homeTitle')}
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-white/55">{t('homeSubtitle')}</p>
        </div>

        {isLoading && highlightCards.length === 0 ? (
          <div className="flex gap-4 overflow-hidden">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-52 sm:h-56 w-[84vw] sm:w-[360px] lg:w-[410px] shrink-0 rounded-2xl bg-zinc-200 dark:bg-[#141419] border border-zinc-200 dark:border-white/[0.08] animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="no-scrollbar -mx-4 sm:-mx-6 lg:-mx-10 flex gap-4 overflow-x-auto px-4 sm:px-6 lg:px-10 pb-1 snap-x snap-mandatory scroll-smooth">
            {highlightCards.map((card, idx) => (
              <div
                key={card.id}
                style={{
                  background: `linear-gradient(135deg, ${card.accentFrom}, ${card.accentTo})`,
                  animationDelay: !reduceMotion ? `${Math.min(idx, 5) * 70}ms` : undefined,
                }}
                className={`group relative flex h-52 sm:h-56 w-[84vw] sm:w-[360px] lg:w-[410px] shrink-0 snap-start flex-col justify-between overflow-hidden rounded-2xl border border-black/10 dark:border-white/[0.09] p-5 transition-transform duration-300 hover:-translate-y-1 shadow-md dark:shadow-none ${
                  !reduceMotion ? 'animate-card-enter' : ''
                }`}
              >
                <div className="absolute inset-0 opacity-50 transition-transform duration-500 ease-out group-hover:scale-[1.06] will-change-transform">
                  <ArtworkImage src={card.artwork} alt={card.title} className="h-full w-full" iconSize={40} />
                </div>
                {richMotion && (
                  <div
                    aria-hidden="true"
                    className="animate-sheen-glide pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/25 to-transparent"
                    style={{ animationDelay: `${idx * 1.4}s` }}
                  />
                )}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(180deg, rgba(8,8,12,0.16) 0%, rgba(8,8,12,0.52) 52%, rgba(8,8,12,0.92) 100%)',
                  }}
                />

                <div className="relative z-10 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-white/85">
                    {card.eyebrow}
                  </span>
                  <span className="font-mono-tabular text-[11px] text-white/70">
                    {card.tracks.length} {t('tracksUnit')}
                  </span>
                </div>

                <div className="relative z-10 flex items-end justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <MarqueeText
                      as="h2"
                      text={card.title}
                      disabled={batterySaver}
                      touchCycle={false}
                      className="font-display text-lg sm:text-xl font-bold tracking-tight text-white"
                    />
                    <p className="mt-1 text-xs sm:text-sm text-white/80 line-clamp-2">{card.subtitle}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => card.tracks[0] && onPlayTrack(card.tracks[0], card.tracks)}
                    aria-label={`${t('play')} ${card.title}`}
                    className="tactile-btn flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-black shadow-lg hover:bg-white/90"
                  >
                    <Play size={18} className="fill-current translate-x-[1.5px]" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </RevealSection>

      {/* 2. Recently Played / Recommended Starter Queue */}
      {showRecents && (
        <RevealSection
          reduceMotion={reduceMotion}
          revealKey="home:recents"
          delayMs={40}
          ariaLabel={hasUserHistory ? t('recentlyPlayed') : t('quickStart')}
        >
          <CarouselRow
            title={hasUserHistory ? t('recentlyPlayed') : t('quickStart')}
            subtitle={hasUserHistory ? t('recentlyPlayedSub') : t('quickStartSub')}
          >
            {recentTracks.map((track, idx) => {
              const active = currentTrackId === track.id;
              return (
                <div
                  key={track.id}
                  {...getCardLongPressHandlers(track)}
                  style={!reduceMotion ? { animationDelay: `${Math.min(idx, 8) * 45}ms` } : undefined}
                  className={`group w-36 sm:w-40 shrink-0 snap-start ${!reduceMotion ? 'animate-card-enter' : ''}`}
                >
                  <button
                    type="button"
                    onClick={() => onPlayTrack(track, recentTracks)}
                    aria-label={`${t('play')} ${track.title} - ${track.artist}`}
                    className="relative block aspect-square w-full overflow-hidden rounded-2xl bg-zinc-200 dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] text-left focus:outline-none transition-transform duration-300 group-hover:-translate-y-1 shadow-sm dark:shadow-none"
                  >
                    <div className="h-full w-full transition-transform duration-500 ease-out group-hover:scale-[1.06] will-change-transform">
                      <ArtworkImage src={track.artwork} alt={track.title} className="h-full w-full" iconSize={32} />
                    </div>
                    {active && isPlaying && !reduceMotion && (
                      <div className="absolute top-2.5 left-2.5 flex items-end gap-[2px] h-4 px-1.5 py-1 rounded-md bg-black/65">
                        <span className="eq-bar w-[3px] h-full rounded-full bg-rose-400" style={{ animationDelay: '0ms' }} />
                        <span className="eq-bar w-[3px] h-full rounded-full bg-rose-400" style={{ animationDelay: '220ms' }} />
                        <span className="eq-bar w-[3px] h-full rounded-full bg-rose-400" style={{ animationDelay: '410ms' }} />
                      </div>
                    )}
                    <div
                      className={`absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-black/75 text-white transition-all duration-300 ${
                        active
                          ? 'opacity-100 translate-y-0 ring-1 ring-rose-400/70'
                          : 'opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0'
                      }`}
                    >
                      <Play size={16} className="fill-white translate-x-[1px]" />
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayTrack(track, recentTracks)}
                    className="mt-2 flex w-full items-center gap-1 text-left text-sm font-semibold text-zinc-900 dark:text-white hover:text-rose-500 dark:hover:text-rose-300 transition-colors min-w-0"
                  >
                    <MarqueeText
                      as="span"
                      text={track.title}
                      disabled={batterySaver}
                      touchCycle={active}
                    />
                    {track.explicit && <ExplicitBadge />}
                  </button>
                  <button
                    type="button"
                    onClick={() => onArtistClick(track.artist)}
                    className="block w-full truncate text-left text-xs text-zinc-500 dark:text-white/55 hover:text-zinc-900 dark:hover:text-white/85 transition-colors"
                  >
                    {track.artist}
                  </button>
                </div>
              );
            })}
          </CarouselRow>
        </RevealSection>
      )}

      {/* 3. Genres & Moods */}
      <RevealSection reduceMotion={reduceMotion} revealKey="home:genres" delayMs={60} ariaLabel={t('genresTitle')}>
        <div className="mb-3.5">
          <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
            {t('genresTitle')}
          </h2>
          <p className="mt-0.5 text-xs sm:text-sm text-zinc-600 dark:text-white/50">{t('genresSub')}</p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {genreCards.map((genre, idx) => (
            <button
              key={genre.id}
              type="button"
              onClick={() => genre.tracks[0] && onPlayTrack(genre.tracks[0], genre.tracks)}
              style={{
                background: `linear-gradient(145deg, ${genre.accentFrom}, ${genre.accentTo})`,
                animationDelay: !reduceMotion ? `${idx * 45}ms` : undefined,
              }}
              className={`tactile-btn group relative flex min-h-[116px] flex-col justify-between overflow-hidden rounded-2xl border border-black/10 dark:border-white/[0.08] p-3.5 text-left transition-transform duration-300 hover:-translate-y-1 shadow-sm dark:shadow-none ${
                !reduceMotion ? 'animate-card-enter' : ''
              }`}
            >
              <div className="pointer-events-none absolute -right-4 -bottom-4 h-20 w-20 rotate-12 overflow-hidden rounded-xl opacity-65 shadow-xl transition-transform duration-500 ease-out group-hover:rotate-6 group-hover:scale-110 will-change-transform">
                <ArtworkImage src={genre.artwork} alt={genre.title} className="h-full w-full" iconSize={20} />
              </div>
              <div className="relative z-10 flex items-center justify-between gap-2">
                <span className="font-display text-base font-bold text-white tracking-tight">
                  {genre.title}
                </span>
              </div>
              <p className="relative z-10 mt-2 max-w-[82%] text-[11px] leading-snug text-white/85 line-clamp-2">
                {genre.subtitle}
              </p>
            </button>
          ))}
        </div>
      </RevealSection>

      {/* 4. Stations & Made For You */}
      <RevealSection reduceMotion={reduceMotion} revealKey="home:stations" delayMs={80} ariaLabel={t('stationsTitle')}>
        <CarouselRow title={t('stationsTitle')} subtitle={t('stationsSub')}>
          {stationCards.map((station, idx) => (
            <button
              key={station.id}
              type="button"
              onClick={() => station.tracks[0] && onPlayTrack(station.tracks[0], station.tracks)}
              style={!reduceMotion ? { animationDelay: `${idx * 55}ms` } : undefined}
              className={`group w-40 sm:w-44 shrink-0 snap-start text-left focus:outline-none ${
                !reduceMotion ? 'animate-card-enter' : ''
              }`}
            >
              <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-zinc-200 dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] transition-transform duration-300 group-hover:-translate-y-1 shadow-sm dark:shadow-none">
                <div className="h-full w-full transition-transform duration-500 ease-out group-hover:scale-[1.06] will-change-transform">
                  <ArtworkImage src={station.artwork} alt={station.title} className="h-full w-full" iconSize={34} />
                </div>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent"
                />
                <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-white/90">
                    <Radio size={12} className="text-rose-300" />
                    {station.tag}
                  </span>
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-black opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300">
                    <Play size={14} className="fill-current translate-x-[1px]" />
                  </span>
                </div>
              </div>
              <p className="mt-2 truncate text-sm font-semibold text-zinc-900 dark:text-white group-hover:text-rose-500 dark:group-hover:text-rose-300 transition-colors">
                {station.title}
              </p>
              <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-white/50">{station.subtitle}</p>
            </button>
          ))}
        </CarouselRow>
      </RevealSection>

      {/* 5. Featured Artists (16 Real Artists with Verified Badges) */}
      {showArtists && (
        <RevealSection reduceMotion={reduceMotion} revealKey="home:artists" delayMs={100} ariaLabel={t('artistsTitle')}>
          <CarouselRow
            title={t('artistsTitle')}
            subtitle={t('artistsSub')}
            actionLabel={onSeeAllArtists ? t('seeAll') : undefined}
            onAction={onSeeAllArtists}
          >
            {isLoading && featuredArtistsList.length === 0
              ? [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                  <div key={i} className="flex w-32 sm:w-36 shrink-0 flex-col items-center">
                    <div className="h-28 w-28 sm:h-32 sm:w-32 rounded-full bg-zinc-200 dark:bg-[#15151b] border border-zinc-200 dark:border-white/[0.08] animate-pulse" />
                    <div className="mt-2.5 h-3.5 w-24 rounded bg-zinc-200 dark:bg-white/10 animate-pulse" />
                    <div className="mt-1.5 h-3 w-16 rounded bg-zinc-100 dark:bg-white/5 animate-pulse" />
                  </div>
                ))
              : featuredArtistsList.map((artist, idx) => (
                  <button
                    key={artist.id || `artist-${artist.name.trim().toLowerCase()}-${idx}`}
                    type="button"
                    onClick={() => onArtistClick(artist.name, artist.artwork, artist.id)}
                    style={!reduceMotion ? { animationDelay: `${Math.min(idx, 10) * 35}ms` } : undefined}
                    className={`group flex w-32 sm:w-36 shrink-0 snap-start flex-col items-center text-center focus:outline-none ${
                      !reduceMotion ? 'animate-card-enter' : ''
                    }`}
                  >
                    <div className="relative h-28 w-28 sm:h-32 sm:w-32">
                      {richMotion && (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute -inset-1 rounded-full bg-rose-500/20 opacity-0 blur-md transition-opacity duration-500 group-hover:opacity-100"
                        />
                      )}
                      <div className="relative h-full w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-[#15151b] border border-zinc-200 dark:border-white/[0.12] shadow-md dark:shadow-lg transition-all duration-300 group-hover:border-rose-400/50 group-hover:-translate-y-1">
                        <div className="h-full w-full transition-transform duration-500 ease-out group-hover:scale-[1.08] will-change-transform">
                          <ArtworkImage src={artist.artwork} alt={artist.name} className="h-full w-full" iconSize={32} />
                        </div>
                      </div>
                    </div>
                    <p className="mt-2.5 flex w-full items-center justify-center gap-1 text-sm font-semibold text-zinc-900 dark:text-white group-hover:text-rose-500 dark:group-hover:text-rose-300 transition-colors">
                      <span className="truncate">{artist.name}</span>
                      <VerifiedBadge size={13} title={t('verifiedArtist')} />
                    </p>
                    <p className="w-full truncate text-xs text-zinc-500 dark:text-white/50">{artist.genre}</p>
                  </button>
                ))}
          </CarouselRow>
        </RevealSection>
      )}

      {/* 6. Replay 2025 & Curated Track Picks */}
      <RevealSection reduceMotion={reduceMotion} revealKey="home:replay" delayMs={120} ariaLabel={t('curatedForYou')}>
        <div className="space-y-6">
          {/* Replay 2025 Highlight Card */}
          <div className="group relative overflow-hidden rounded-2xl border border-black/10 dark:border-white/[0.08] bg-gradient-to-r from-[#22111b] via-[#15131c] to-[#111319] p-5 sm:p-6 shadow-md dark:shadow-none">
            {richMotion && (
              <div
                aria-hidden="true"
                className="animate-halo-breathe pointer-events-none absolute -top-24 -right-16 h-64 w-64 rounded-full bg-rose-500/15 blur-3xl"
              />
            )}
            <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
              <div className="flex items-center gap-4 min-w-0">
                <div className="h-20 w-20 sm:h-24 sm:w-24 shrink-0 overflow-hidden rounded-2xl border border-white/10 shadow-xl transition-transform duration-500 group-hover:scale-[1.04]">
                  <ArtworkImage
                    src={replayArtwork}
                    alt={replaySummary.title}
                    className="h-full w-full"
                    iconSize={28}
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-300">
                    <Sparkles size={13} />
                    <span>{t('replayYear')}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular text-white/65">
                      {quickPickTracks.length} {t('tracksUnit')}
                    </span>
                  </div>
                  <h2 className="mt-1 font-display text-lg sm:text-xl font-bold text-white truncate">
                    {replaySummary.title}
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-white/65 line-clamp-2">
                    {replaySummary.subtitle}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => quickPickTracks[0] && onPlayTrack(quickPickTracks[0], quickPickTracks)}
                className="tactile-btn inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-black hover:bg-white/90"
              >
                <Play size={16} className="fill-current" />
                <span>{t('playReplay')}</span>
              </button>
            </div>
          </div>

          {/* Multi-Column Quick Picks */}
          <div>
            <div className="mb-3">
              <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
                {t('curatedForYou')}
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-zinc-600 dark:text-white/50">
                {t('curatedForYouSub')}
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              <div className="rounded-2xl bg-white dark:bg-[#121217] border border-zinc-200/80 dark:border-white/[0.08] p-2 divide-y divide-zinc-100 dark:divide-white/[0.04] shadow-sm dark:shadow-none">
                {leftColumnTracks.map((track) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    isCurrent={currentTrackId === track.id}
                    isPlaying={isPlaying}
                    isFavorite={isFavorite(track.id)}
                    isOffline={isOffline(track.id)}
                    isDownloading={downloadingIds.has(track.id)}
                    onPlay={() => onPlayTrack(track, quickPickTracks)}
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

              {rightColumnTracks.length > 0 && (
                <div className="rounded-2xl bg-white dark:bg-[#121217] border border-zinc-200/80 dark:border-white/[0.08] p-2 divide-y divide-zinc-100 dark:divide-white/[0.04] shadow-sm dark:shadow-none">
                  {rightColumnTracks.map((track) => (
                    <TrackRow
                      key={track.id}
                      track={track}
                      isCurrent={currentTrackId === track.id}
                      isPlaying={isPlaying}
                      isFavorite={isFavorite(track.id)}
                      isOffline={isOffline(track.id)}
                      isDownloading={downloadingIds.has(track.id)}
                      onPlay={() => onPlayTrack(track, quickPickTracks)}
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
              )}
            </div>
          </div>
        </div>
      </RevealSection>
    </div>
  );
};

export const ListenNowView = React.memo(ListenNowViewComponent);
