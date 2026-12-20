import React, { useRef, useState } from 'react';

interface SlimSliderProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
  ariaLabel: string;
  accentColor?: string;
  surfaceTone?: 'dark' | 'auto';
  className?: string;
}

export const SlimSlider: React.FC<SlimSliderProps> = ({
  value,
  min = 0,
  max = 1,
  step = 0.01,
  onChange,
  ariaLabel,
  accentColor,
  surfaceTone = 'dark',
  className = '',
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const safeSpan = Math.max(0.0001, max - min);
  const ratio = Math.max(0, Math.min(1, (value - min) / safeSpan));

  const computeValueFromPointer = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return value;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return value;
    const nextRatio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const raw = min + nextRatio * safeSpan;
    const snapped = step > 0 ? Math.round(raw / step) * step : raw;
    return Math.max(min, Math.min(max, Number(snapped.toFixed(4))));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    onChange(computeValueFromPointer(e.clientX));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    onChange(computeValueFromPointer(e.clientX));
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const keyStep = Math.max(step, safeSpan * 0.05);
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onChange(Math.min(max, Number((value + keyStep).toFixed(4))));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onChange(Math.max(min, Number((value - keyStep).toFixed(4))));
    }
  };

  const resolvedAccent = accentColor || 'var(--heaven-accent, #22d3ee)';
  const baseTrackClass =
    surfaceTone === 'auto'
      ? 'bg-zinc-300/80 dark:bg-white/18'
      : 'bg-white/20';

  const restingFillColor =
    surfaceTone === 'auto'
      ? accentColor || 'var(--heaven-accent, #f43f5e)'
      : 'rgba(255, 255, 255, 0.96)';

  return (
    <div
      ref={trackRef}
      role="slider"
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      data-dragging={isDragging ? 'true' : 'false'}
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onKeyDown={handleKeyDown}
      className={`group relative flex h-8 cursor-pointer items-center touch-none select-none outline-none focus:outline-none focus-visible:outline-none rounded-full ${className}`}
    >
      {/* Clean sleek bar-only slider (no circular thumb knob): h-1 idle, h-1.5 hover, h-2 drag */}
      <div
        className={`relative w-full overflow-hidden rounded-full transition-[height] duration-150 ease-out ${baseTrackClass} ${
          isDragging ? 'h-2' : 'h-1 group-hover:h-1.5'
        }`}
      >
        {/* Active Fill */}
        <div
          className="h-full w-full origin-left rounded-full will-change-transform transition-[background-color,box-shadow] duration-150"
          style={{
            transform: `scaleX(${ratio})`,
            backgroundColor:
              isDragging && surfaceTone === 'auto' ? resolvedAccent : restingFillColor,
            boxShadow: isDragging ? '0 0 12px rgba(255, 255, 255, 0.55)' : 'none',
          }}
        />
      </div>
    </div>
  );
};
