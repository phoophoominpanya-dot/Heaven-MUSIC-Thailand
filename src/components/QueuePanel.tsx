import React, { useRef, useState } from 'react';
import { GripVertical, Infinity as InfinityIcon, Play, Repeat, Repeat1, Shuffle, X } from 'lucide-react';
import { useI18n } from '../i18n/useTranslation';
import type { AutoMixStyle, RepeatMode, TrackItem } from '../types/music';
import { ArtworkImage } from './ArtworkImage';
import { ExplicitBadge } from './ExplicitBadge';
import { MarqueeText } from './MarqueeText';

interface QueuePanelProps {
  queue: TrackItem[];
  currentIndex: number;
  isPlaying: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  autoplay: boolean;
  autoMixStyle: AutoMixStyle;
  onSelectIndex: (index: number) => void;
  onRemoveIndex: (index: number) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleAutoplay: () => void;
  onChangeAutoMixStyle: (style: AutoMixStyle) => void;
}

const MIX_STYLE_OPTIONS: Array<{ id: AutoMixStyle; label: string }> = [
  { id: 'crossfade', label: 'Smooth' },
  { id: 'beatmatch', label: 'Beatmatch' },
  { id: 'echo', label: 'Echo Fade' },
  { id: 'quickcut', label: 'Quick Cut' },
];

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const QueuePanel: React.FC<QueuePanelProps> = ({
  queue,
  currentIndex,
  isPlaying,
  shuffle,
  repeat,
  autoplay,
  autoMixStyle,
  onSelectIndex,
  onRemoveIndex,
  onReorder,
  onToggleShuffle,
  onCycleRepeat,
  onToggleAutoplay,
  onChangeAutoMixStyle,
}) => {
  const { t, lang } = useI18n();
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const touchDragRef = useRef<{ index: number; startY: number } | null>(null);

  const handleTouchStartHandle = (e: React.TouchEvent, idx: number) => {
    e.stopPropagation();
    touchDragRef.current = { index: idx, startY: e.touches[0].clientY };
    setDragIdx(idx);
    setOverIdx(idx);
  };

  const handleTouchMoveHandle = (e: React.TouchEvent) => {
    if (!touchDragRef.current || !listRef.current) return;
    const clientY = e.touches[0].clientY;
    const rows = Array.from(listRef.current.querySelectorAll<HTMLElement>('[data-queue-idx]'));
    for (const row of rows) {
      const rect = row.getBoundingClientRect();
      if (clientY >= rect.top && clientY <= rect.bottom) {
        const targetIdx = Number(row.dataset.queueIdx);
        if (!Number.isNaN(targetIdx)) setOverIdx(targetIdx);
        break;
      }
    }
  };

  const handleTouchEndHandle = () => {
    if (touchDragRef.current !== null && overIdx !== null && touchDragRef.current.index !== overIdx) {
      onReorder(touchDragRef.current.index, overIdx);
    }
    touchDragRef.current = null;
    setDragIdx(null);
    setOverIdx(null);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Header & Controls */}
      <div className="space-y-3 px-2 pb-3 pt-1 border-b border-white/10">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-white truncate">
              {lang === 'en' ? 'Up Next' : 'คิวเพลงถัดไป'}
            </h2>
            <p className="text-xs text-white/55 font-mono-tabular">
              {queue.length} {t('tracksUnit')}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label={t('shuffle')}
              className={`flex h-10 w-10 items-center justify-center rounded-full border transition-colors ${
                shuffle
                  ? 'border-rose-400 text-rose-400 bg-rose-500/15'
                  : 'border-white/10 text-white/65 hover:text-white'
              }`}
            >
              <Shuffle size={16} />
            </button>
            <button
              type="button"
              onClick={onCycleRepeat}
              aria-label={lang === 'en' ? 'Repeat' : 'เล่นซ้ำ'}
              className={`flex h-10 w-10 items-center justify-center rounded-full border transition-colors ${
                repeat !== 'off'
                  ? 'border-rose-400 text-rose-400 bg-rose-500/15'
                  : 'border-white/10 text-white/65 hover:text-white'
              }`}
            >
              {repeat === 'one' ? <Repeat1 size={16} /> : <Repeat size={16} />}
            </button>
            <button
              type="button"
              onClick={onToggleAutoplay}
              aria-label={lang === 'en' ? 'Autoplay' : 'เล่นอัตโนมัติ'}
              className={`flex h-10 w-10 items-center justify-center rounded-full border transition-colors ${
                autoplay
                  ? 'border-rose-400 text-rose-400 bg-rose-500/15'
                  : 'border-white/10 text-white/65 hover:text-white'
              }`}
            >
              <InfinityIcon size={17} />
            </button>
          </div>
        </div>

        {/* Auto-Mix Style Quick Selector */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {MIX_STYLE_OPTIONS.map((opt) => {
            const active = autoMixStyle === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeAutoMixStyle(opt.id)}
                className={`h-8 rounded-full px-3 text-[11px] font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-rose-400 text-rose-300 bg-rose-500/15'
                    : 'border-white/10 text-white/60 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Queue List */}
      <div ref={listRef} className="no-scrollbar flex-1 overflow-y-auto py-3 space-y-1 pb-16">
        {queue.map((item, idx) => {
          const isCurrent = idx === currentIndex;
          const isDragOver = overIdx === idx && dragIdx !== null && dragIdx !== idx;

          return (
            <div
              key={`${item.id}-${idx}`}
              data-queue-idx={idx}
              draggable
              onDragStart={(e) => {
                setDragIdx(idx);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(idx));
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (overIdx !== idx) setOverIdx(idx);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIdx !== null && dragIdx !== idx) onReorder(dragIdx, idx);
                setDragIdx(null);
                setOverIdx(null);
              }}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx((cur) => (cur === idx ? null : cur))}
              onDragEnd={() => {
                setDragIdx(null);
                setOverIdx(null);
              }}
              className={`virtual-row group flex items-center gap-3 rounded-2xl px-2.5 py-2 transition-colors ${
                isCurrent ? 'bg-white/14' : 'hover:bg-white/[0.07]'
              } ${isDragOver ? 'ring-1 ring-rose-400/80 bg-white/10' : ''} ${
                dragIdx === idx ? 'opacity-50' : 'opacity-100'
              }`}
            >
              <div
                onTouchStart={(e) => handleTouchStartHandle(e, idx)}
                onTouchMove={handleTouchMoveHandle}
                onTouchEnd={handleTouchEndHandle}
                aria-label={lang === 'en' ? 'Drag to reorder' : 'ลากเพื่อสลับลำดับ'}
                className="flex h-11 w-7 shrink-0 cursor-grab active:cursor-grabbing items-center justify-center text-white/35 hover:text-white/70 touch-none"
              >
                <GripVertical size={17} />
              </div>

              <button
                type="button"
                onClick={() => onSelectIndex(idx)}
                className="flex min-w-0 flex-1 items-center gap-3 text-left focus:outline-none"
              >
                <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg">
                  <ArtworkImage src={item.artwork} alt={item.title} className="h-full w-full" iconSize={18} />
                  {isCurrent && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                      {isPlaying ? (
                        <div className="flex items-end gap-[2px] h-3.5" aria-hidden="true">
                          <span className="w-[3px] bg-rose-400 rounded-full animate-pulse h-2.5" />
                          <span className="w-[3px] bg-rose-400 rounded-full animate-pulse h-3.5" />
                          <span className="w-[3px] bg-rose-400 rounded-full animate-pulse h-2" />
                        </div>
                      ) : (
                        <Play size={14} className="text-white fill-white" />
                      )}
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <MarqueeText
                      as="p"
                      text={item.title}
                      hovered={hoveredIdx === idx}
                      touchCycle={isCurrent}
                      className={`text-[14px] font-semibold ${isCurrent ? 'text-rose-400' : 'text-white'}`}
                    />
                    {item.explicit && <ExplicitBadge variant="on-dark" />}
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-white/55 truncate">
                    <span className="truncate">{item.artist}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular shrink-0">{formatDuration(item.duration)}</span>
                  </div>
                </div>
              </button>

              {queue.length > 1 && (
                <button
                  type="button"
                  onClick={() => onRemoveIndex(idx)}
                  aria-label={lang === 'en' ? `Remove ${item.title} from queue` : `นำ ${item.title} ออกจากคิว`}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white/35 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-white/10 hover:text-white transition-opacity"
                >
                  <X size={16} />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
