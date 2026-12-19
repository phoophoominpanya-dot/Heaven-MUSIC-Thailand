import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronUp, Play, Shuffle } from 'lucide-react';
import { useI18n, type AppLanguage } from '../i18n/useTranslation';
import { useTrackAccentColor } from '../hooks/useTrackAccentColor';
import { buildAlbumSurfacePalette } from '../utils/colorTheme';
import { fetchAlbumDetailClient } from '../utils/clientCatalog';
import { getCachedAlbum, setCachedAlbum } from '../utils/mediaCache';
import type { AlbumDetail, AlbumSummary, TrackItem } from '../types/music';
import { ArtworkImage } from './ArtworkImage';
import { TrackRow } from './TrackRow';

interface AlbumDetailViewProps {
  albumId: string;
  initialAlbum?: AlbumSummary | null;
  backLabel: string;
  batterySaver?: boolean;
  onBack: () => void;
  currentTrackId?: string;
  isPlaying: boolean;
  isFavorite: (id: string) => boolean;
  isOffline: (id: string) => boolean;
  downloadingIds: Set<string>;
  onPlayTrack: (track: TrackItem, listContext?: TrackItem[]) => void;
  onShufflePlay?: (tracks: TrackItem[]) => void;
  onAddToQueue: (track: TrackItem) => void;
  onToggleFavorite: (track: TrackItem) => void;
  onToggleOffline: (track: TrackItem) => void;
  onArtistClick?: (artist: string) => void;
  onOpenTrackMenu?: (track: TrackItem, anchor?: { x: number; y: number }) => void;
}

function getCategoryLabel(category: AlbumSummary['category'] | undefined, lang: AppLanguage): string {
  switch (category) {
    case 'single':
      return lang === 'en' ? 'Single' : 'ซิงเกิล';
    case 'ep':
      return lang === 'en' ? 'EP' : 'อีพี (EP)';
    case 'live':
      return lang === 'en' ? 'Live Album' : 'อัลบั้มแสดงสด';
    case 'compilation':
      return lang === 'en' ? 'Compilation' : 'อัลบั้มรวมฮิต';
    case 'appears_on':
      return lang === 'en' ? 'Appears On' : 'ร่วมงาน';
    case 'album':
    default:
      return lang === 'en' ? 'Album' : 'อัลบั้ม';
  }
}

function formatTotalMinutes(tracks: TrackItem[], lang: AppLanguage): string {
  const totalSec = tracks.reduce((sum, t) => sum + (t.duration || 0), 0);
  if (totalSec <= 0) return '';
  const mins = Math.max(1, Math.round(totalSec / 60));
  return lang === 'en' ? `${mins} min` : `${mins} นาที`;
}

function buildDetailFromSummary(summary: AlbumSummary): AlbumDetail {
  return {
    id: summary.id,
    title: summary.title,
    artist: summary.artist,
    artwork: summary.artwork,
    year: summary.year,
    category: summary.category,
    description: summary.description,
    tracks: summary.tracks || [],
  };
}

function resolveInitialAlbumDetail(
  albumId: string,
  lang: AppLanguage,
  initialAlbum?: AlbumSummary | null
): AlbumDetail | null {
  const cached = getCachedAlbum(albumId, lang);
  if (cached) return cached;
  if (initialAlbum?.tracks?.length) {
    const detail = buildDetailFromSummary(initialAlbum);
    setCachedAlbum(albumId, lang, detail);
    return detail;
  }
  return null;
}

const AlbumDetailViewComponent: React.FC<AlbumDetailViewProps> = ({
  albumId,
  initialAlbum,
  backLabel,
  batterySaver = false,
  onBack,
  currentTrackId,
  isPlaying,
  isFavorite,
  isOffline,
  downloadingIds,
  onPlayTrack,
  onShufflePlay,
  onAddToQueue,
  onToggleFavorite,
  onToggleOffline,
  onArtistClick,
  onOpenTrackMenu,
}) => {
  const { t, lang } = useI18n();
  const initialAlbumRef = useRef(initialAlbum);
  initialAlbumRef.current = initialAlbum;

  const [album, setAlbum] = useState<AlbumDetail | null>(() =>
    resolveInitialAlbumDetail(albumId, lang, initialAlbum)
  );
  const rootRef = useRef<HTMLDivElement | null>(null);
  const lastScrolledAlbumIdRef = useRef<string | null>(null);
  const [loading, setLoading] = useState<boolean>(
    () => !resolveInitialAlbumDetail(albumId, lang, initialAlbum)
  );
  const [descExpanded, setDescExpanded] = useState(false);
  const [isExiting, setIsExiting] = useState(false);

  // Extract album artwork dominant hue without overriding global playing-track CSS accent
  const albumTheme = useTrackAccentColor(
    album?.artwork || initialAlbum?.artwork,
    '#f43f5e',
    false,
    false
  );
  const surface = useMemo(() => buildAlbumSurfacePalette(albumTheme.rgb), [albumTheme.rgb]);

  useEffect(() => {
    setIsExiting(false);
    if (lastScrolledAlbumIdRef.current !== albumId) {
      lastScrolledAlbumIdRef.current = albumId;
      setDescExpanded(false);
      const scrollContainer = rootRef.current?.closest('main');
      if (scrollContainer) {
        scrollContainer.scrollTop = 0;
      }
      if (typeof window !== 'undefined') {
        window.scrollTo(0, 0);
      }
    }

    const cached = getCachedAlbum(albumId, lang);
    if (cached && cached.tracks.length > 0) {
      setAlbum(cached);
      setLoading(false);
      return;
    }

    const summary = initialAlbumRef.current;
    if (summary?.id === albumId && summary.tracks?.length) {
      const detail = buildDetailFromSummary(summary);
      setCachedAlbum(albumId, lang, detail);
      setAlbum(detail);
      setLoading(false);
      return;
    }

    // Reuse already-loaded tracks from the other language while updating localized text if available
    const otherLang: AppLanguage = lang === 'en' ? 'th' : 'en';
    const crossLangCached = getCachedAlbum(albumId, otherLang);
    if (crossLangCached && crossLangCached.tracks.length > 0) {
      const catLabel = getCategoryLabel(summary?.category || crossLangCached.category, lang);
      const localizedDetail: AlbumDetail = {
        ...crossLangCached,
        description:
          summary?.description ||
          (lang === 'en'
            ? `${catLabel} by ${crossLangCached.artist} (${crossLangCached.year || 'Latest'}) · ${crossLangCached.tracks.length} tracks in high-fidelity audio.`
            : `ผลงาน${catLabel}จาก ${crossLangCached.artist} (${crossLangCached.year || 'ล่าสุด'}) จำนวน ${
                crossLangCached.tracks.length
              } แทร็ก พร้อมคุณภาพเสียงคมชัดในแบบฉบับของศิลปิน`),
      };
      setCachedAlbum(albumId, lang, localizedDetail);
      setAlbum(localizedDetail);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const hintTitle = summary?.title ? `&title=${encodeURIComponent(summary.title)}` : '';
        const hintArtist = summary?.artist ? `&artist=${encodeURIComponent(summary.artist)}` : '';
        let data: AlbumDetail | null = null;
        try {
          const res = await fetch(`/api/album?id=${encodeURIComponent(albumId)}${hintTitle}${hintArtist}`);
          if (res.ok) {
            data = (await res.json()) as AlbumDetail;
          }
        } catch {
          data = null;
        }

        if (!data || !Array.isArray(data.tracks) || data.tracks.length === 0) {
          data = await fetchAlbumDetailClient(albumId, summary?.title, summary?.artist);
        }

        if (!data) throw new Error('Album not found');

        if (!cancelled) {
          const fallbackMeta = initialAlbumRef.current;
          const safeTracks = Array.isArray(data.tracks) ? data.tracks : [];
          const catLabel = getCategoryLabel(data.category || fallbackMeta?.category, lang);
          const enrichedDetail: AlbumDetail = {
            ...data,
            tracks: safeTracks,
            artwork: data.artwork || fallbackMeta?.artwork || safeTracks[0]?.artwork || '',
            category: data.category || fallbackMeta?.category,
            description:
              data.description ||
              fallbackMeta?.description ||
              (lang === 'en'
                ? `${catLabel} by ${data.artist} (${data.year || 'Latest'}) · ${safeTracks.length} tracks in high-fidelity audio.`
                : `ผลงาน${catLabel}จาก ${data.artist} (${data.year || 'ล่าสุด'}) จำนวน ${
                    safeTracks.length
                  } แทร็ก พร้อมคุณภาพเสียงคมชัดในแบบฉบับของศิลปิน`),
          };
          if (enrichedDetail.tracks.length > 0) {
            setCachedAlbum(albumId, lang, enrichedDetail);
          }
          setAlbum(enrichedDetail);
        }
      } catch (err) {
        console.warn('[AlbumDetail] Failed to load album:', albumId, err);
        if (!cancelled) setAlbum(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [albumId, lang]);

  const handleBackSmooth = () => {
    if (batterySaver) {
      onBack();
      return;
    }
    setIsExiting(true);
    window.setTimeout(onBack, 190);
  };

  const handleShuffle = () => {
    if (!album?.tracks.length) return;
    if (onShufflePlay) {
      onShufflePlay(album.tracks);
      return;
    }
    const shuffled = [...album.tracks].sort(() => Math.random() - 0.5);
    onPlayTrack(shuffled[0], shuffled);
  };

  return (
    <div
      ref={rootRef}
      data-testid="album-detail-canvas"
      className={`relative -mx-4 sm:-mx-6 lg:-mx-10 -mt-5 min-h-[calc(100dvh-70px)] px-4 sm:px-6 lg:px-10 pt-5 pb-24 md:pb-16 text-white transition-colors duration-500 ${
        !batterySaver ? (isExiting ? 'animate-page-exit' : 'animate-page-expand') : ''
      }`}
      style={{
        backgroundColor: surface.bottomBg,
        backgroundImage: surface.pageGradientCss,
      }}
    >
      <div className="mx-auto w-full max-w-[1440px] space-y-6">
        <button
          type="button"
          onClick={handleBackSmooth}
          className="tactile-btn inline-flex h-11 items-center gap-2 rounded-full bg-black/45 border border-white/15 px-4 text-sm font-medium text-white/95 hover:bg-black/60 transition-colors"
        >
          <ArrowLeft size={16} />
          <span className="truncate max-w-[240px] sm:max-w-none">{backLabel}</span>
        </button>

        {loading ? (
          <div className="space-y-4">
            <div className="h-56 rounded-3xl bg-white/10 border border-white/10 animate-pulse" />
            <div className="space-y-2">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="h-14 rounded-2xl bg-white/10 animate-pulse" />
              ))}
            </div>
          </div>
        ) : album ? (
          <>
            <div
              className="relative overflow-hidden flex flex-col sm:flex-row items-start sm:items-end gap-5 sm:gap-7 rounded-3xl border p-5 sm:p-7 shadow-2xl"
              style={{
                background: surface.heroGradientCss,
                borderColor: surface.cardBorderRgba,
              }}
            >
              <div className="h-44 w-44 sm:h-52 sm:w-52 shrink-0 overflow-hidden rounded-2xl bg-black/30 shadow-2xl ring-1 ring-white/15">
                <ArtworkImage src={album.artwork} alt={album.title} className="h-full w-full" iconSize={44} />
              </div>

              <div className="min-w-0 flex-1">
                <p
                  className="text-xs font-semibold tracking-wide"
                  style={{ color: albumTheme.shade300 }}
                >
                  {[getCategoryLabel(album.category, lang), album.genre, album.year].filter(Boolean).join(' · ')}
                </p>
                <h1
                  className="font-display mt-1 text-2xl sm:text-4xl font-bold tracking-tight text-white line-clamp-2"
                  style={{ textWrap: 'balance' }}
                >
                  {album.title}
                </h1>
                <button
                  type="button"
                  onClick={() => onArtistClick?.(album.artist)}
                  className="mt-1.5 text-sm sm:text-base font-medium text-white/85 hover:text-white hover:underline text-left"
                >
                  {album.artist}
                </button>

                {album.description && (
                  <div className="mt-3 max-w-2xl">
                    <p
                      className={`text-xs sm:text-sm text-white/75 leading-relaxed ${
                        descExpanded ? '' : 'line-clamp-2'
                      }`}
                    >
                      {album.description}
                    </p>
                    {album.description.length > 85 && (
                      <button
                        type="button"
                        onClick={() => setDescExpanded((v) => !v)}
                        className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-white/90 hover:text-white transition-opacity"
                      >
                        <span>
                          {descExpanded
                            ? lang === 'en'
                              ? 'Show Less'
                              : 'ย่อลง'
                            : lang === 'en'
                            ? 'Read More'
                            : 'อ่านต่อ'}
                        </span>
                        {descExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      </button>
                    )}
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-3">
                  {album.tracks.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => onPlayTrack(album.tracks[0], album.tracks)}
                        className="tactile-btn inline-flex h-11 items-center gap-2 rounded-full px-6 text-sm font-semibold shadow-lg transition-opacity hover:opacity-90"
                        style={{ backgroundColor: surface.accentHex, color: surface.accentTextHex }}
                      >
                        <Play size={16} className="fill-current" />
                        <span>{t('playAll')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleShuffle}
                        className="tactile-btn inline-flex h-11 items-center gap-2 rounded-full bg-white/14 border border-white/15 px-5 text-sm font-semibold text-white hover:bg-white/22 transition-colors"
                      >
                        <Shuffle size={15} />
                        <span>{t('shuffle')}</span>
                      </button>
                    </>
                  )}

                  <span className="text-xs font-mono-tabular text-white/70">
                    {[`${album.tracks.length} ${t('tracksUnit')}`, formatTotalMinutes(album.tracks, lang)]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
              </div>
            </div>

            <div
              className="rounded-3xl border p-2 sm:p-3 divide-y divide-white/[0.08]"
              style={{
                backgroundColor: surface.cardBgRgba,
                borderColor: surface.cardBorderRgba,
              }}
            >
              {album.tracks.length > 0 ? (
                album.tracks.map((track, idx) => (
                  <TrackRow
                    key={`${track.id}-${idx}`}
                    track={track}
                    trackIndexNumber={track.trackNumber || idx + 1}
                    forceDarkSurface
                    isCurrent={currentTrackId === track.id}
                    isPlaying={isPlaying}
                    isFavorite={isFavorite(track.id)}
                    isOffline={isOffline(track.id)}
                    isDownloading={downloadingIds.has(track.id)}
                    onPlay={() => onPlayTrack(track, album.tracks)}
                    onAddToQueue={() => onAddToQueue(track)}
                    onToggleFavorite={() => onToggleFavorite(track)}
                    onToggleOffline={() => onToggleOffline(track)}
                    onArtistClick={onArtistClick}
                    onOpenContextMenu={
                      onOpenTrackMenu ? (anchor) => onOpenTrackMenu(track, anchor) : undefined
                    }
                  />
                ))
              ) : (
                <div className="py-12 text-center text-sm text-white/65">
                  {lang === 'en' ? 'No tracks found in this album' : 'ไม่พบรายชื่อเพลงในอัลบั้มนี้'}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="py-16 text-center text-sm text-white/70">
            {lang === 'en' ? 'Album not found' : 'ไม่พบข้อมูลอัลบั้มนี้'}
          </div>
        )}
      </div>
    </div>
  );
};

export const AlbumDetailView = React.memo(AlbumDetailViewComponent);
