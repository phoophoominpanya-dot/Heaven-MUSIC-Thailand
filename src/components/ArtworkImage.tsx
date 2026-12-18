import React, { useEffect, useState } from 'react';
import { Music2 } from 'lucide-react';
import { isImageCachedLoaded, markImageCachedLoaded } from '../utils/mediaCache';

interface ArtworkImageProps {
  src?: string;
  alt: string;
  className?: string;
  iconSize?: number;
  fit?: 'cover' | 'contain';
  priority?: boolean;
  onDimensions?: (width: number, height: number) => void;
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
  const [hasError, setHasError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    setHasError(false);
    setRetryCount(0);
  }, [src]);

  const baseSrc = src
    ? src.startsWith('/') || src.startsWith('data:') || src.startsWith('blob:')
      ? src
      : `/api/artwork?url=${encodeURIComponent(src)}`
    : '';
  const proxiedSrc =
    baseSrc && retryCount > 0
      ? `${baseSrc}${baseSrc.includes('?') ? '&' : '?'}r=${retryCount}`
      : baseSrc;
  const isCached = isImageCachedLoaded(proxiedSrc);

  if (!proxiedSrc || hasError) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-rose-500/30 via-zinc-800 to-zinc-900 text-white/50 ${className}`}
        aria-label={alt}
      >
        <Music2 size={iconSize} strokeWidth={1.6} />
      </div>
    );
  }

  return (
    <img
      src={proxiedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      loading={priority || isCached ? 'eager' : 'lazy'}
      decoding={isCached || priority ? 'sync' : 'async'}
      fetchPriority={priority ? 'high' : 'auto'}
      onLoad={(e) => {
        markImageCachedLoaded(proxiedSrc);
        if (onDimensions) {
          const img = e.currentTarget;
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            onDimensions(img.naturalWidth, img.naturalHeight);
          }
        }
      }}
      onError={() => {
        if (retryCount < 2 && baseSrc.startsWith('/api/artwork')) {
          window.setTimeout(() => setRetryCount((c) => c + 1), 400 * (retryCount + 1));
        } else {
          setHasError(true);
        }
      }}
      className={`${fit === 'contain' ? 'object-contain' : 'object-cover'} select-none ${className}`}
    />
  );
};

export const ArtworkImage = React.memo(ArtworkImageComponent);
