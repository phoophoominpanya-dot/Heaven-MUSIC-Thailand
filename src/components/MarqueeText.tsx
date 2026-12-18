import React, { useEffect, useRef, useState } from 'react';

interface MarqueeTextProps {
  text: string;
  className?: string;
  as?: 'span' | 'p' | 'h1' | 'h2' | 'h3';
  disabled?: boolean;
  speedPxPerSec?: number;
  /** Optional external hover state (e.g. from parent card/row) */
  hovered?: boolean;
  /** Whether touch/coarse devices auto-cycle gently between rest and scroll (default: true) */
  touchCycle?: boolean;
}

export const MarqueeText: React.FC<MarqueeTextProps> = ({
  text,
  className = '',
  as: Tag = 'span',
  disabled = false,
  speedPxPerSec = 34,
  hovered,
  touchCycle = true,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<HTMLSpanElement | null>(null);

  const [overflowPx, setOverflowPx] = useState(0);
  const [selfHovered, setSelfHovered] = useState(false);
  const [isCoarsePointer, setIsCoarsePointer] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  // Transform driver state: offset 0 = at rest, -overflowPx = scrolled to end
  const [translateX, setTranslateX] = useState(0);
  const [transitionCss, setTransitionCss] = useState('transform 480ms cubic-bezier(0.22, 1, 0.36, 1)');

  const isActiveHover = Boolean(hovered || selfHovered);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const coarseMq = window.matchMedia('(hover: none), (pointer: coarse)');
    const motionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      setIsCoarsePointer(coarseMq.matches);
      setReduceMotion(motionMq.matches);
    };
    sync();
    coarseMq.addEventListener?.('change', sync);
    motionMq.addEventListener?.('change', sync);
    return () => {
      coarseMq.removeEventListener?.('change', sync);
      motionMq.removeEventListener?.('change', sync);
    };
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    const textEl = measureRef.current;
    if (!container || !textEl) return;

    let rafId = 0;
    const measure = () => {
      rafId = 0;
      const containerW = container.clientWidth;
      const scrollW = textEl.scrollWidth;
      const diff = scrollW - containerW;
      setOverflowPx(diff > 4 ? Math.ceil(diff) + 6 : 0);
    };
    const scheduleMeasure = () => {
      if (!rafId) rafId = window.requestAnimationFrame(measure);
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(scheduleMeasure);
    ro.observe(container);
    ro.observe(textEl);
    return () => {
      ro.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [text, className]);

  useEffect(() => {
    const motionOff = disabled || reduceMotion || overflowPx <= 0;
    if (motionOff) {
      setTransitionCss('transform 380ms cubic-bezier(0.22, 1, 0.36, 1)');
      setTranslateX(0);
      return;
    }

    let cancelled = false;
    let timer = 0;

    const scrollDurationMs = Math.min(9000, Math.max(1600, Math.round((overflowPx / speedPxPerSec) * 1000)));
    const resetDurationMs = Math.min(2200, Math.max(600, Math.round((overflowPx / (speedPxPerSec * 1.9)) * 1000)));

    if (!isCoarsePointer) {
      // Desktop: truncated cleanly at rest; gently scroll on hover, slide smoothly back on mouse leave
      if (!isActiveHover) {
        setTransitionCss('transform 500ms cubic-bezier(0.22, 1, 0.36, 1)');
        setTranslateX(0);
        return;
      }

      const runHoverLoop = () => {
        if (cancelled) return;
        setTransitionCss(`transform ${scrollDurationMs}ms cubic-bezier(0.32, 0.04, 0.68, 0.96)`);
        setTranslateX(-overflowPx);

        timer = window.setTimeout(() => {
          if (cancelled) return;
          // Pause briefly at end, then glide back to start
          timer = window.setTimeout(() => {
            if (cancelled) return;
            setTransitionCss(`transform ${resetDurationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`);
            setTranslateX(0);

            timer = window.setTimeout(() => {
              if (!cancelled) runHoverLoop();
            }, resetDurationMs + 1400);
          }, 1150);
        }, scrollDurationMs);
      };

      // Small delay so quick brush-overs feel calm
      timer = window.setTimeout(runHoverLoop, 180);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }

    // Android / Touch: gentle pause-and-scroll cycle (never non-stop restless spinning)
    if (!touchCycle) {
      setTransitionCss('none');
      setTranslateX(0);
      return;
    }

    const runTouchCycle = () => {
      if (cancelled) return;
      // 1. Comfortable initial rest so eye reads start of title cleanly
      setTransitionCss('transform 500ms cubic-bezier(0.22, 1, 0.36, 1)');
      setTranslateX(0);

      timer = window.setTimeout(() => {
        if (cancelled) return;
        // 2. Gentle linear-eased pan to reveal overflowing tail
        setTransitionCss(`transform ${scrollDurationMs}ms cubic-bezier(0.35, 0.05, 0.65, 0.95)`);
        setTranslateX(-overflowPx);

        timer = window.setTimeout(() => {
          if (cancelled) return;
          // 3. Rest at end, then softly return
          timer = window.setTimeout(() => {
            if (cancelled) return;
            setTransitionCss(`transform ${resetDurationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`);
            setTranslateX(0);

            timer = window.setTimeout(() => {
              if (!cancelled) runTouchCycle();
            }, resetDurationMs + 2800);
          }, 1500);
        }, scrollDurationMs);
      }, 2200);
    };

    runTouchCycle();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [disabled, reduceMotion, overflowPx, speedPxPerSec, isCoarsePointer, isActiveHover, touchCycle]);

  const isOverflowing = overflowPx > 0;
  const isAtRest = translateX === 0;
  const maskCss =
    isOverflowing && isAtRest && !(disabled || reduceMotion)
      ? 'linear-gradient(to right, black 0%, black calc(100% - 14px), transparent 100%)'
      : isOverflowing && !isAtRest
      ? 'linear-gradient(to right, transparent 0%, black 10px, black calc(100% - 12px), transparent 100%)'
      : undefined;

  return (
    <Tag
      ref={containerRef as React.RefObject<HTMLDivElement & HTMLHeadingElement & HTMLParagraphElement & HTMLSpanElement>}
      onMouseEnter={() => setSelfHovered(true)}
      onMouseLeave={() => setSelfHovered(false)}
      title={text}
      className={`block min-w-0 max-w-full overflow-hidden whitespace-nowrap ${
        isOverflowing && (disabled || reduceMotion) ? 'truncate' : ''
      } ${className}`}
      style={
        maskCss
          ? {
              maskImage: maskCss,
              WebkitMaskImage: maskCss,
            }
          : undefined
      }
    >
      <span
        ref={measureRef}
        className={`inline-block whitespace-nowrap ${isOverflowing && !isAtRest ? 'will-change-transform' : ''}`}
        style={{
          transform: `translate3d(${translateX}px, 0, 0)`,
          transition: transitionCss,
        }}
      >
        {text}
      </span>
    </Tag>
  );
};
