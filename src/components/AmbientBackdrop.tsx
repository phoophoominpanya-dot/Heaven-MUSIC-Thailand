import React, { useEffect, useRef, useState } from 'react';
import type { PerformanceTier } from '../types/music';

interface AmbientBackdropProps {
  artworkUrl?: string;
  batterySaver?: boolean;
  performanceTier?: PerformanceTier;
  isVisible?: boolean;
  isPlaying?: boolean;
}

interface BackdropLayerPair {
  primary: string;
  warped: string | null;
  palette: Array<[number, number, number]>;
}

const DEFAULT_AURA =
  'radial-gradient(circle at 26% 24%, #2e1525 0%, #12101a 54%, #060609 100%)';

const DARK_SCRIM =
  'radial-gradient(ellipse 90% 86% at 45% 46%, rgba(4,5,8,0.16) 18%, rgba(3,4,7,0.62) 100%), linear-gradient(180deg, rgba(4,5,8,0.34) 0%, rgba(4,5,8,0.14) 46%, rgba(3,4,7,0.66) 100%)';

const DEFAULT_PALETTE: Array<[number, number, number]> = [
  [244, 114, 182],
  [251, 191, 36],
  [167, 139, 250],
];

/**
 * Living Blurred Album Artwork Backdrop:
 * - Scales canvas resolution, blur passes, and GPU mesh drift layers automatically
 *   across device hardware tiers ('high' | 'balanced' | 'lite').
 */
export const AmbientBackdrop: React.FC<AmbientBackdropProps> = React.memo(
  ({ artworkUrl, batterySaver = false, performanceTier = 'high', isVisible = true, isPlaying = true }) => {
    const [layers, setLayers] = useState<[BackdropLayerPair | null, BackdropLayerPair | null]>([
      null,
      null,
    ]);
    const [activeSlot, setActiveSlot] = useState<0 | 1>(0);

    const pass1CanvasRef = useRef<HTMLCanvasElement | null>(null);
    const primaryCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const warpedCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const activeSlotRef = useRef<0 | 1>(0);
    const paletteRef = useRef<Array<[number, number, number]>>(DEFAULT_PALETTE);

    useEffect(() => {
      if (batterySaver || !artworkUrl) return;

      let cancelled = false;
      const proxied = artworkUrl.startsWith('/')
        ? artworkUrl
        : `/api/artwork?url=${encodeURIComponent(artworkUrl)}`;

      const img = new Image();
      img.crossOrigin = 'anonymous';

      const primarySize = performanceTier === 'lite' ? 96 : performanceTier === 'balanced' ? 192 : 320;
      const blurPx = performanceTier === 'lite' ? 8 : performanceTier === 'balanced' ? 11 : 14;
      const sampleDim = performanceTier === 'lite' ? 72 : 144;
      const includeWarpedMesh = performanceTier === 'high';

      img.onload = () => {
        if (cancelled) return;
        try {
          if (!pass1CanvasRef.current) {
            pass1CanvasRef.current = document.createElement('canvas');
          }
          const p1 = pass1CanvasRef.current;
          p1.width = sampleDim;
          p1.height = sampleDim;
          const p1Ctx = p1.getContext('2d');
          if (!p1Ctx) return;
          p1Ctx.imageSmoothingEnabled = true;
          p1Ctx.imageSmoothingQuality = performanceTier === 'lite' ? 'medium' : 'high';
          p1Ctx.clearRect(0, 0, sampleDim, sampleDim);
          p1Ctx.drawImage(img, 0, 0, sampleDim, sampleDim);

          const sampled: Array<[number, number, number]> = [];
          try {
            const sampleData = p1Ctx.getImageData(0, 0, sampleDim, sampleDim).data;
            const coords = [
              [Math.floor(sampleDim * 0.16), Math.floor(sampleDim * 0.16)],
              [Math.floor(sampleDim * 0.8), Math.floor(sampleDim * 0.25)],
              [Math.floor(sampleDim * 0.5), Math.floor(sampleDim * 0.75)],
            ];
            for (const [cx, cy] of coords) {
              const offset = (cy * sampleDim + cx) * 4;
              const r = Math.min(255, sampleData[offset] + 45);
              const g = Math.min(255, sampleData[offset + 1] + 45);
              const b = Math.min(255, sampleData[offset + 2] + 45);
              sampled.push([r, g, b]);
            }
          } catch {
            // ignore
          }
          const palette = sampled.length === 3 ? sampled : DEFAULT_PALETTE;
          paletteRef.current = palette;

          if (!primaryCanvasRef.current) {
            primaryCanvasRef.current = document.createElement('canvas');
          }
          const c1 = primaryCanvasRef.current;
          c1.width = primarySize;
          c1.height = primarySize;
          const ctx1 = c1.getContext('2d');
          if (!ctx1) return;

          const pad = Math.round(primarySize * 0.08);
          ctx1.clearRect(0, 0, primarySize, primarySize);
          ctx1.fillStyle = '#07070b';
          ctx1.fillRect(0, 0, primarySize, primarySize);
          ctx1.save();
          ctx1.imageSmoothingEnabled = true;
          ctx1.imageSmoothingQuality = performanceTier === 'lite' ? 'medium' : 'high';
          if ('filter' in ctx1) {
            ctx1.filter = `blur(${blurPx}px) saturate(1.26) brightness(0.78)`;
          }
          ctx1.drawImage(p1, -pad, -pad, primarySize + pad * 2, primarySize + pad * 2);
          ctx1.restore();

          ctx1.fillStyle = 'rgba(5, 6, 10, 0.2)';
          ctx1.fillRect(0, 0, primarySize, primarySize);

          let warpedUrl: string | null = null;
          if (includeWarpedMesh) {
            if (!warpedCanvasRef.current) {
              warpedCanvasRef.current = document.createElement('canvas');
            }
            const c2 = warpedCanvasRef.current;
            c2.width = 256;
            c2.height = 256;
            const ctx2 = c2.getContext('2d');
            if (ctx2) {
              ctx2.clearRect(0, 0, 256, 256);
              ctx2.save();
              ctx2.translate(128, 128);
              ctx2.rotate(-0.35);
              ctx2.scale(-1, 1);
              ctx2.imageSmoothingEnabled = true;
              ctx2.imageSmoothingQuality = 'high';
              if ('filter' in ctx2) {
                ctx2.filter = 'blur(20px) saturate(1.34) brightness(0.74)';
              }
              ctx2.drawImage(p1, -156, -156, 312, 312);
              ctx2.restore();
              warpedUrl = c2.toDataURL('image/jpeg', 0.85);
            }
          }

          const primaryUrl = c1.toDataURL('image/jpeg', performanceTier === 'lite' ? 0.78 : 0.88);
          const nextSlot: 0 | 1 = activeSlotRef.current === 0 ? 1 : 0;
          activeSlotRef.current = nextSlot;

          setLayers((prev) => {
            const updated: [BackdropLayerPair | null, BackdropLayerPair | null] = [...prev] as [
              BackdropLayerPair | null,
              BackdropLayerPair | null,
            ];
            updated[nextSlot] = { primary: primaryUrl, warped: warpedUrl, palette };
            return updated;
          });
          setActiveSlot(nextSlot);
        } catch {
          // ignore
        } finally {
          img.onload = null;
          img.onerror = null;
          img.src = '';
        }
      };

      img.onerror = () => {
        img.onload = null;
        img.onerror = null;
        img.src = '';
      };

      img.src = proxied;

      return () => {
        cancelled = true;
        img.onload = null;
        img.onerror = null;
        img.src = '';
      };
    }, [artworkUrl, batterySaver, performanceTier]);

    if (batterySaver) {
      return <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 bg-black" />;
    }

    const isStaticLite = performanceTier === 'lite';
    const shouldDrift = !isStaticLite && isVisible && isPlaying;
    const playState: React.CSSProperties = isStaticLite
      ? { animation: 'none' }
      : { animationPlayState: shouldDrift ? 'running' : 'paused' };

    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#060609]"
        style={{ backgroundImage: DEFAULT_AURA }}
      >
        {layers[0] && (
          <div
            className="absolute inset-0 will-change-[opacity]"
            style={{
              opacity: activeSlot === 0 ? 1 : 0,
              transition: 'opacity 0.95s ease',
            }}
          >
            <div
              className={`ambient-layer ${isStaticLite ? '' : 'ambient-drift-a'} absolute inset-[-22%] bg-cover bg-center will-change-transform`}
              style={{ backgroundImage: `url(${layers[0].primary})`, ...playState }}
            />
            {layers[0].warped && (
              <div
                className="ambient-layer ambient-drift-mesh absolute inset-[-24%] bg-cover bg-center will-change-transform"
                style={{
                  backgroundImage: `url(${layers[0].warped})`,
                  opacity: 0.45,
                  ...playState,
                }}
              />
            )}
          </div>
        )}
        {layers[1] && (
          <div
            className="absolute inset-0 will-change-[opacity]"
            style={{
              opacity: activeSlot === 1 ? 1 : 0,
              transition: 'opacity 0.95s ease',
            }}
          >
            <div
              className={`ambient-layer ${isStaticLite ? '' : 'ambient-drift-b'} absolute inset-[-22%] bg-cover bg-center will-change-transform`}
              style={{ backgroundImage: `url(${layers[1].primary})`, ...playState }}
            />
            {layers[1].warped && (
              <div
                className="ambient-layer ambient-drift-mesh absolute inset-[-24%] bg-cover bg-center will-change-transform"
                style={{
                  backgroundImage: `url(${layers[1].warped})`,
                  opacity: 0.45,
                  ...playState,
                }}
              />
            )}
          </div>
        )}

        <div className="absolute inset-0" style={{ background: DARK_SCRIM }} />
      </div>
    );
  }
);

AmbientBackdrop.displayName = 'AmbientBackdrop';
