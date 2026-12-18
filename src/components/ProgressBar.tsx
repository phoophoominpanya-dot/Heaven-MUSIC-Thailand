import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/useTranslation';

interface ProgressBarProps {
  audioRef: React.RefObject<HTMLAudioElement | null>;
  duration: number;
  isPlaying: boolean;
  isVisible: boolean;
  onSeek: (seconds: number) => void;
}

function formatTime(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00';
  const secs = Math.floor(totalSeconds);
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  audioRef,
  duration,
  isPlaying,
  isVisible,
  onSeek,
}) => {
  const { lang } = useI18n();
  const fillRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [displaySeconds, setDisplaySeconds] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragRatioRef = useRef<number | null>(null);
  const lastWholeSecRef = useRef(-1);

  const safeDuration = Math.max(duration || audioRef.current?.duration || 0, 1);

  const applyRatioVisuals = (ratio: number) => {
    const clamped = Math.max(0, Math.min(1, ratio));
    if (fillRef.current) {
      fillRef.current.style.transform = `scaleX(${clamped})`;
    }
    if (thumbRef.current) {
      thumbRef.current.style.left = `${(clamped * 100).toFixed(3)}%`;
    }
  };

  // Continuous 60fps bar progression via requestAnimationFrame when playing & visible
  useEffect(() => {
    const updateVisuals = (time: number) => {
      const ratio = Math.max(0, Math.min(1, time / safeDuration));
      if (dragRatioRef.current === null) {
        applyRatioVisuals(ratio);
      }
      const whole = Math.floor(time);
      if (whole !== lastWholeSecRef.current && dragRatioRef.current === null) {
        lastWholeSecRef.current = whole;
        setDisplaySeconds(whole);
      }
    };

    if (audioRef.current) {
      updateVisuals(audioRef.current.currentTime || 0);
    }

    if (!isPlaying || !isVisible) {
      return;
    }

    let rafId = 0;
    const tick = () => {
      if (audioRef.current) {
        updateVisuals(audioRef.current.currentTime || 0);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [audioRef, isPlaying, isVisible, safeDuration]);

  // Sync immediately on native seeked event even while paused
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onSeeked = () => {
      const t = audio.currentTime || 0;
      const ratio = Math.max(0, Math.min(1, t / safeDuration));
      applyRatioVisuals(ratio);
      const whole = Math.floor(t);
      lastWholeSecRef.current = whole;
      setDisplaySeconds(whole);
    };
    audio.addEventListener('seeked', onSeeked);
    return () => audio.removeEventListener('seeked', onSeeked);
  }, [audioRef, safeDuration]);

  const computeRatioFromPointer = (clientX: number): number => {
    if (!trackRef.current) return 0;
    const rect = trackRef.current.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    const ratio = computeRatioFromPointer(e.clientX);
    dragRatioRef.current = ratio;
    applyRatioVisuals(ratio);
    setDisplaySeconds(Math.floor(ratio * safeDuration));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRatioRef.current === null) return;
    const ratio = computeRatioFromPointer(e.clientX);
    dragRatioRef.current = ratio;
    applyRatioVisuals(ratio);
    setDisplaySeconds(Math.floor(ratio * safeDuration));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRatioRef.current === null) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const ratio = computeRatioFromPointer(e.clientX);
    dragRatioRef.current = null;
    setIsDragging(false);
    const targetSec = ratio * safeDuration;
    lastWholeSecRef.current = Math.floor(targetSec);
    setDisplaySeconds(Math.floor(targetSec));
    onSeek(targetSec);
  };

  const remaining = Math.max(0, Math.floor(safeDuration) - displaySeconds);

  return (
    <div className="w-full select-none">
      <div
        ref={trackRef}
        role="slider"
        aria-label={lang === 'en' ? 'Track progress' : 'ตำแหน่งเวลาเพลง'}
        aria-valuemin={0}
        aria-valuemax={Math.floor(safeDuration)}
        aria-valuenow={displaySeconds}
        data-dragging={isDragging ? 'true' : 'false'}
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') onSeek((audioRef.current?.currentTime || 0) + 5);
          if (e.key === 'ArrowLeft') onSeek(Math.max(0, (audioRef.current?.currentTime || 0) - 5));
        }}
        className="group relative flex h-8 cursor-pointer items-center touch-none focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded-full"
      >
        <div
          className={`relative w-full overflow-hidden rounded-full bg-white/20 transition-[height] duration-150 ease-out ${
            isDragging ? 'h-[7px]' : 'h-[5px] group-hover:h-[6px]'
          }`}
        >
          <div
            ref={fillRef}
            className="h-full w-full origin-left rounded-full will-change-transform transition-[background-color,box-shadow] duration-150"
            style={{
              transform: 'scaleX(0)',
              backgroundColor: isDragging
                ? 'var(--heaven-accent-light, #fb7185)'
                : 'rgba(255, 255, 255, 0.92)',
              boxShadow: isDragging
                ? '0 0 10px var(--heaven-accent, #f43f5e), 0 0 22px rgba(var(--heaven-accent-rgb, 244, 63, 94), 0.85)'
                : 'none',
            }}
          />
        </div>

        {/* Thumb hidden on rest & hover -> Neon illuminated point while dragging */}
        <div
          ref={thumbRef}
          aria-hidden="true"
          className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white transition-[opacity,transform,box-shadow] duration-150 ${
            isDragging ? 'h-4 w-4 opacity-100 scale-100' : 'h-3 w-3 opacity-0 scale-0'
          }`}
          style={{
            left: '0%',
            boxShadow: isDragging
              ? '0 0 0 2px var(--heaven-accent-light, #fb7185), 0 0 12px var(--heaven-accent, #f43f5e), 0 0 26px rgba(var(--heaven-accent-rgb, 244, 63, 94), 0.95)'
              : 'none',
          }}
        />
      </div>

      <div className="flex items-center justify-between text-[11px] font-medium text-white/65 font-mono-tabular -mt-0.5">
        <span className={isDragging ? 'text-white font-semibold transition-colors' : 'transition-colors'}>
          {formatTime(displaySeconds)}
        </span>
        <span>-{formatTime(remaining)}</span>
      </div>
    </div>
  );
};
