import { useCallback, useEffect, useRef } from 'react';
import type React from 'react';

interface LongPressAnchor {
  x: number;
  y: number;
}

export function useLongPressContextMenu<T>(
  onOpen?: (item: T, anchor: LongPressAnchor) => void,
  delayMs = 460
) {
  const timerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const suppressedUntilRef = useRef<number>(0);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPosRef.current = null;
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const getHandlers = useCallback(
    (item: T) => {
      if (!onOpen) return {};

      return {
        onContextMenu: (e: React.MouseEvent) => {
          e.preventDefault();
          e.stopPropagation();
          clearTimer();
          onOpen(item, { x: e.clientX, y: e.clientY });
        },
        onPointerDown: (e: React.PointerEvent) => {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          const target = e.target as HTMLElement | null;
          // Ignore explicit action buttons inside the row unless right-clicked
          if (target?.closest('[data-ignore-longpress="true"]')) return;
          clearTimer();
          const x = e.clientX;
          const y = e.clientY;
          startPosRef.current = { x, y };
          timerRef.current = window.setTimeout(() => {
            timerRef.current = null;
            startPosRef.current = null;
            suppressedUntilRef.current = Date.now() + 450;
            if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
              try {
                navigator.vibrate(12);
              } catch {
                // ignore
              }
            }
            onOpen(item, { x, y });
          }, delayMs);
        },
        onPointerMove: (e: React.PointerEvent) => {
          const start = startPosRef.current;
          if (!start) return;
          if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) {
            clearTimer();
          }
        },
        onPointerUp: clearTimer,
        onPointerCancel: clearTimer,
        onClickCapture: (e: React.MouseEvent) => {
          if (Date.now() < suppressedUntilRef.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        },
      };
    },
    [onOpen, delayMs, clearTimer]
  );

  return { getHandlers };
}
