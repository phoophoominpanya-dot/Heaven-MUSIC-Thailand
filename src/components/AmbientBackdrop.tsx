import React, { useEffect, useRef, useState } from 'react';
import type { PerformanceTier } from '../types/music';
import { resolveArtworkSrc } from '../utils/apiBase';
import { extractNaturalCoverColors } from '../utils/lyricsRedesignHelpers';

interface AmbientBackdropProps {
  artworkUrl?: string;
  batterySaver?: boolean;
  performanceTier?: PerformanceTier;
  isVisible?: boolean;
  isPlaying?: boolean;
}

const DEFAULT_NATURAL_ORBS: [string, string, string] = [
  'rgb(72, 58, 92)',
  'rgb(48, 66, 94)',
  'rgb(86, 54, 72)',
];

/**
 * Dynamic Blurred Cover Art Backdrop:
 * - Scales the active cover artwork full-screen with blur(70px) brightness(0.45) + gentle 20s slow zoom
 * - Extracts 3 natural dominant colors from the cover art (no oversaturated neon clamping)
 * - Renders 3 GPU-accelerated floating color orbs (350px-450px, blur-[90px], opacity-40) via translate3d
 */
export const AmbientBackdrop: React.FC<AmbientBackdropProps> = React.memo(
  ({
    artworkUrl,
    batterySaver = false,
    performanceTier = 'high',
    isVisible = true,
    isPlaying = true,
  }) => {
    const [orbColors, setOrbColors] = useState<[string, string, string]>(DEFAULT_NATURAL_ORBS);
    const [artLoaded, setArtLoaded] = useState(false);
    const paletteCacheRef = useRef<Map<string, [string, string, string]>>(new Map());
    const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);

    const resolvedSrc = artworkUrl ? resolveArtworkSrc(artworkUrl) : '';

    useEffect(() => {
      setArtLoaded(false);
      if (batterySaver || !artworkUrl || !resolvedSrc) {
        setOrbColors(DEFAULT_NATURAL_ORBS);
        return;
      }

      const cached = paletteCacheRef.current.get(artworkUrl);
      if (cached) {
        setOrbColors(cached);
        return;
      }

      let cancelled = false;
      const img = new Image();
      img.crossOrigin = 'anonymous';

      img.onload = () => {
        if (cancelled) return;
        try {
          if (!sampleCanvasRef.current) {
            sampleCanvasRef.current = document.createElement('canvas');
          }
          const canvas = sampleCanvasRef.current;
          const dim = 32;
          canvas.width = dim;
          canvas.height = dim;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;

          ctx.clearRect(0, 0, dim, dim);
          ctx.drawImage(img, 0, 0, dim, dim);
          const { data } = ctx.getImageData(0, 0, dim, dim);
          const natural = extractNaturalCoverColors(data);

          paletteCacheRef.current.set(artworkUrl, natural);
          if (paletteCacheRef.current.size > 120) {
            const firstKey = paletteCacheRef.current.keys().next().value;
            if (firstKey) paletteCacheRef.current.delete(firstKey);
          }

          if (!cancelled) {
            setOrbColors(natural);
          }
        } catch {
          // Keep smooth default tones on tainted canvas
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

      img.src = resolvedSrc;

      return () => {
        cancelled = true;
        img.onload = null;
        img.onerror = null;
        img.src = '';
      };
    }, [artworkUrl, resolvedSrc, batterySaver]);

    if (batterySaver) {
      return (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 bg-[#09090c]" />
      );
    }

    const isStaticLite = performanceTier === 'lite';
    const shouldAnimate = !isStaticLite && isVisible && isPlaying;
    const playStateStyle: React.CSSProperties = isStaticLite
      ? { animation: 'none' }
      : { animationPlayState: shouldAnimate ? 'running' : 'paused' };

    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#09090c]"
      >
        {/* Blurred Cover Artwork Base with subtle slow zoom */}
        {resolvedSrc && (
          <img
            key={resolvedSrc}
            src={resolvedSrc}
            alt=""
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setArtLoaded(true)}
            className={`inset-0 w-full h-full object-cover scale-125 transition-opacity duration-700 ${
              isStaticLite ? '' : 'cover-art-slow-zoom'
            } ${artLoaded ? 'opacity-100' : 'opacity-0'}`}
            style={{
              position: 'absolute',
              filter: 'blur(75px) brightness(0.56) saturate(1.22)',
              ...playStateStyle,
            }}
          />
        )}

        {/* Fallback subtle base tint while cover image settles */}
        <div
          className="absolute inset-0 transition-opacity duration-700"
          style={{
            opacity: artLoaded && resolvedSrc ? 0.16 : 0.85,
            background: `radial-gradient(circle at 50% 45%, ${orbColors[0]} 0%, #09090c 78%)`,
          }}
        />

        {/* 3 Large GPU-Composited Floating Orbs from Natural Cover Colors */}
        <div className="absolute inset-0 overflow-hidden">
          <div
            className={`${isStaticLite ? '' : 'cover-orb-1'} absolute top-[8%] left-[10%] h-[360px] w-[360px] sm:h-[440px] sm:w-[440px] rounded-full blur-[90px] opacity-40`}
            style={{
              backgroundColor: orbColors[0],
              transition: 'background-color 1.1s ease',
              ...playStateStyle,
            }}
          />

          <div
            className={`${isStaticLite ? '' : 'cover-orb-2'} absolute top-[26%] right-[8%] h-[350px] w-[350px] sm:h-[420px] sm:w-[420px] rounded-full blur-[90px] opacity-40`}
            style={{
              backgroundColor: orbColors[1],
              transition: 'background-color 1.1s ease',
              ...playStateStyle,
            }}
          />

          {!isStaticLite && (
            <div
              className="cover-orb-3 absolute bottom-[6%] left-[24%] h-[380px] w-[380px] sm:h-[450px] sm:w-[450px] rounded-full blur-[90px] opacity-40"
              style={{
                backgroundColor: orbColors[2],
                transition: 'background-color 1.1s ease',
                ...playStateStyle,
              }}
            />
          )}
        </div>

        {/* Soft contrast scrim preserving rich cover color depth while keeping lyrics crisp */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 98% 92% at 50% 48%, rgba(9,9,12,0.06) 38%, rgba(9,9,12,0.34) 100%)',
          }}
        />
      </div>
    );
  }
);

AmbientBackdrop.displayName = 'AmbientBackdrop';
