import React, { useEffect, useMemo, useState } from 'react';
import { Music2 } from 'lucide-react';
import { apiUrl, getApiBaseUrl, resolveArtworkSrc } from '../utils/apiBase';
import {
  getCachedArtworkUrl,
  isImageCachedLoaded,
  markImageCachedLoaded,
  setCachedArtworkUrl,
} from '../utils/mediaCache';

interface ArtworkImageProps {
  src?: string;
  alt: string;
  className?: string;
  iconSize?: number;
  fit?: 'cover' | 'contain';
  priority?: boolean;
  onDimensions?: (width: number, height: number) => void;
}

function upgradeToHttps(raw?: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (trimmed.startsWith('http://')) {
    return `https://${trimmed.slice(7)}`;
  }
  return trimmed;
}

function buildArtworkCandidates(rawSrc?: string, alt?: string): string[] {
  const candidates: string[] = [];
  const pushUnique = (u: string) => {
    if (u && !candidates.includes(u)) candidates.push(u);
  };

  const normalized = upgradeToHttps(rawSrc);
  if (normalized) {
    // 1. Primary resolved URL (proxy when backend is configured, direct HTTPS on static builds)
    const primary = resolveArtworkSrc(normalized);
    pushUnique(primary);

    // 2. Direct HTTPS fallback (vital when proxy times out or is blocked)
    if (/^https:\/\//i.test(normalized)) {
      pushUnique(normalized);
      // 3. Apple/iTunes or Saavn resolution fallback when high-res fails
      if (normalized.includes('1000x1000')) {
        pushUnique(normalized.replace('1000x1000', '600x600'));
      } else if (normalized.includes('500x500')) {
        pushUnique(normalized.replace('500x500', '150x150'));
      }
      // 4. Configured backend proxy fallback when direct HTTPS fails
      const apiBase = getApiBaseUrl();
      if (apiBase && !primary.includes('/api/artwork')) {
        pushUnique(`${apiUrl('/api/artwork')}?url=${encodeURIComponent(normalized)}`);
      }
    }
  }

  // 5. Previously verified cached artwork URL for this exact title/artist label
  if (alt) {
    const cached = getCachedArtworkUrl(`img:${alt}`);
    if (cached) pushUnique(cached);
  }

  return candidates;
}

const ArtworkImageComponent: React.FC<ArtworkImageProps> = ({
  src,
  alt,
  className = '',
  iconSize = 40,
  fit = 'cover',
  priority = false,
  onDimensions,
}) => {
  const candidates = useMemo(() => buildArtworkCandidates(src, alt), [src, alt]);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setCandidateIdx(0);
    setHasError(false);
  }, [src, alt]);

  const activeSrc = candidates[candidateIdx] || '';
  const isCached = isImageCachedLoaded(activeSrc);

  if (!activeSrc || hasError) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-rose-500/30 via-zinc-800 to-zinc-900 text-white/55 ${className}`}
        aria-label={alt}
      >
        <Music2 size={iconSize} strokeWidth={1.6} />
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      loading={priority || isCached ? 'eager' : 'lazy'}
      decoding={isCached || priority ? 'sync' : 'async'}
      fetchPriority={priority ? 'high' : 'auto'}
      onLoad={(e) => {
        markImageCachedLoaded(activeSrc);
        if (alt && /^https:\/\//i.test(activeSrc)) {
          setCachedArtworkUrl(`img:${alt}`, activeSrc);
        }
        if (onDimensions) {
          const img = e.currentTarget;
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            onDimensions(img.naturalWidth, img.naturalHeight);
          }
        }
      }}
      onError={() => {
        if (candidateIdx + 1 < candidates.length) {
          setCandidateIdx((idx) => idx + 1);
        } else {
          setHasError(true);
        }
      }}
      className={`${fit === 'contain' ? 'object-contain' : 'object-cover'} select-none ${className}`}
    />
  );
};

export const ArtworkImage = React.memo(ArtworkImageComponent);
