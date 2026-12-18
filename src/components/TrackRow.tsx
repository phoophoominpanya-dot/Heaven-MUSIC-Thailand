import React, { useState } from 'react';
import { CheckCircle2, Download, Heart, ListPlus, Loader2, MoreVertical, Play } from 'lucide-react';
import { useLongPressContextMenu } from '../hooks/useLongPressContextMenu';
import { useI18n } from '../i18n/useTranslation';
import type { TrackItem } from '../types/music';
import { ArtworkImage } from './ArtworkImage';
import { ExplicitBadge } from './ExplicitBadge';
import { MarqueeText } from './MarqueeText';

interface TrackRowProps {
  track: TrackItem;
  isCurrent: boolean;
  isPlaying: boolean;
  isFavorite: boolean;
  isOffline: boolean;
  isDownloading: boolean;
  rankLabel?: string;
  trackIndexNumber?: number;
  forceDarkSurface?: boolean;
  onPlay: () => void;
  onAddToQueue: () => void;
  onToggleFavorite: () => void;
  onToggleOffline: () => void;
  onArtistClick?: (artistName: string) => void;
  onOpenContextMenu?: (anchor: { x: number; y: number }) => void;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const TrackRow: React.FC<TrackRowProps> = React.memo(
  ({
    track,
    isCurrent,
    isPlaying,
    isFavorite,
    isOffline,
    isDownloading,
    rankLabel,
    trackIndexNumber,
    forceDarkSurface = false,
    onPlay,
    onAddToQueue,
    onToggleFavorite,
    onToggleOffline,
    onArtistClick,
    onOpenContextMenu,
  }) => {
    const { lang } = useI18n();
    const [rowHovered, setRowHovered] = useState(false);
    const { getHandlers } = useLongPressContextMenu<TrackItem>(
      onOpenContextMenu ? (_item, anchor) => onOpenContextMenu(anchor) : undefined
    );
    const longPressProps = getHandlers(track);

    const rowStateClass = forceDarkSurface
      ? isCurrent
        ? 'bg-white/14 border-white/25'
        : 'bg-transparent border-transparent hover:bg-white/[0.08] hover:border-white/[0.1]'
      : isCurrent
      ? 'bg-zinc-100 dark:bg-[#1c1c24] border-rose-500/40'
      : 'bg-transparent border-transparent hover:bg-zinc-100/80 dark:hover:bg-[#17171d] hover:border-zinc-200/80 dark:hover:border-white/[0.06]';

    return (
      <div
        onMouseEnter={() => setRowHovered(true)}
        onMouseLeave={() => setRowHovered(false)}
        {...longPressProps}
        className={`virtual-row group flex items-center gap-2.5 sm:gap-3 rounded-2xl px-2.5 py-2 border transition-colors ${rowStateClass}`}
      >
        {/* Artwork or Album Track Number + Play Trigger */}
        <button
          type="button"
          onClick={onPlay}
          className="flex min-w-0 flex-1 items-center gap-3 text-left focus:outline-none"
        >
          {typeof trackIndexNumber === 'number' ? (
            <div className="flex h-10 w-8 shrink-0 items-center justify-center">
              {isCurrent && isPlaying ? (
                <div className="flex items-end gap-[2px] h-3.5" aria-hidden="true">
                  <span className="w-[3px] bg-rose-400 rounded-full h-2.5 animate-pulse" />
                  <span className="w-[3px] bg-rose-400 rounded-full h-3.5 animate-pulse" />
                  <span className="w-[3px] bg-rose-400 rounded-full h-2 animate-pulse" />
                </div>
              ) : (
                <span
                  className={`font-mono-tabular text-sm font-semibold ${
                    isCurrent
                      ? forceDarkSurface
                        ? 'text-rose-300'
                        : 'text-rose-500 dark:text-rose-400'
                      : forceDarkSurface
                      ? 'text-white/55 group-hover:text-white'
                      : 'text-zinc-400 dark:text-white/45 group-hover:text-zinc-900 dark:group-hover:text-white'
                  }`}
                >
                  {trackIndexNumber}
                </span>
              )}
            </div>
          ) : (
            <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-zinc-200 dark:bg-[#1a1a22]">
              <ArtworkImage src={track.artwork} alt={track.title} className="h-full w-full" iconSize={20} />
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
                  <Play size={16} className="fill-white text-white" />
                )}
              </div>
            </div>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              {rankLabel && (
                <span
                  className={`shrink-0 font-mono-tabular text-[11px] font-semibold ${
                    forceDarkSurface ? 'text-rose-300' : 'text-rose-500 dark:text-rose-400'
                  }`}
                >
                  {rankLabel}
                </span>
              )}
              <MarqueeText
                as="p"
                text={track.title}
                hovered={rowHovered}
                touchCycle={isCurrent}
                className={`text-[14px] font-semibold ${
                  isCurrent
                    ? forceDarkSurface
                      ? 'text-rose-300'
                      : 'text-rose-500 dark:text-rose-400'
                    : forceDarkSurface
                    ? 'text-white'
                    : 'text-zinc-900 dark:text-white'
                }`}
              />
              {track.explicit && <ExplicitBadge variant={forceDarkSurface ? 'on-dark' : 'auto'} />}
            </div>
            <div
              className={`mt-0.5 flex items-center gap-1.5 text-xs truncate ${
                forceDarkSurface ? 'text-white/65' : 'text-zinc-500 dark:text-white/55'
              }`}
            >
              {onArtistClick ? (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    onArtistClick(track.artist);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.stopPropagation();
                      onArtistClick(track.artist);
                    }
                  }}
                  className={`truncate hover:underline cursor-pointer ${
                    forceDarkSurface ? 'hover:text-white' : 'hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  {track.artist}
                </span>
              ) : (
                <span className="truncate">{track.artist}</span>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular shrink-0">{formatDuration(track.duration)}</span>
            </div>
          </div>
        </button>

        {/* Action Buttons (>= 44px touch targets on mobile) */}
        <div data-ignore-longpress="true" className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onToggleFavorite}
            aria-label={
              isFavorite
                ? lang === 'en'
                  ? 'Remove from favorites'
                  : 'นำออกจากรายการโปรด'
                : lang === 'en'
                ? 'Add to favorites'
                : 'ถูกใจเพลงนี้'
            }
            className={`flex h-10 w-9 sm:h-11 sm:w-10 items-center justify-center rounded-xl transition-colors ${
              isFavorite
                ? 'text-rose-400'
                : forceDarkSurface
                ? 'text-white/55 hover:text-white'
                : 'text-zinc-400 hover:text-zinc-900 dark:text-white/40 dark:hover:text-white'
            }`}
          >
            <Heart size={17} className={isFavorite ? 'fill-rose-500 text-rose-500' : ''} />
          </button>

          <button
            type="button"
            onClick={onToggleOffline}
            aria-label={
              isOffline
                ? lang === 'en'
                  ? 'Remove offline download'
                  : 'ลบไฟล์ออฟไลน์'
                : lang === 'en'
                ? 'Save offline'
                : 'บันทึกฟังออฟไลน์'
            }
            title={
              isOffline
                ? lang === 'en'
                  ? 'Saved offline (tap to remove)'
                  : 'บันทึกออฟไลน์แล้ว (แตะเพื่อลบ)'
                : lang === 'en'
                ? 'Save offline'
                : 'บันทึกฟังออฟไลน์'
            }
            className={`hidden sm:flex h-10 w-9 sm:h-11 sm:w-10 items-center justify-center rounded-xl transition-colors ${
              isOffline
                ? 'text-emerald-400'
                : forceDarkSurface
                ? 'text-white/55 hover:text-white'
                : 'text-zinc-400 hover:text-zinc-900 dark:text-white/40 dark:hover:text-white'
            }`}
          >
            {isDownloading ? (
              <Loader2 size={16} className="animate-spin text-rose-400" />
            ) : isOffline ? (
              <CheckCircle2 size={17} />
            ) : (
              <Download size={17} />
            )}
          </button>

          <button
            type="button"
            onClick={onAddToQueue}
            aria-label={lang === 'en' ? 'Add to queue' : 'เพิ่มลงในคิว'}
            title={lang === 'en' ? 'Add to queue' : 'เพิ่มลงในคิว'}
            className={`flex h-10 w-9 sm:h-11 sm:w-10 items-center justify-center rounded-xl transition-colors ${
              forceDarkSurface
                ? 'text-white/55 hover:text-white'
                : 'text-zinc-400 hover:text-zinc-900 dark:text-white/40 dark:hover:text-white'
            }`}
          >
            <ListPlus size={18} />
          </button>

          {onOpenContextMenu && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                onOpenContextMenu({ x: rect.right, y: rect.bottom });
              }}
              aria-label={lang === 'en' ? `More options for ${track.title}` : `เมนูตัวเลือกของ ${track.title}`}
              title={lang === 'en' ? 'More options' : 'ตัวเลือกเพิ่มเติม'}
              className={`flex h-10 w-9 sm:h-11 sm:w-10 items-center justify-center rounded-xl transition-colors ${
                forceDarkSurface
                  ? 'text-white/55 hover:text-white'
                  : 'text-zinc-400 hover:text-zinc-900 dark:text-white/40 dark:hover:text-white'
              }`}
            >
              <MoreVertical size={17} />
            </button>
          )}
        </div>
      </div>
    );
  }
);

TrackRow.displayName = 'TrackRow';
