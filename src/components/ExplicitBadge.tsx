import React from 'react';

interface ExplicitBadgeProps {
  variant?: 'auto' | 'on-dark';
  title?: string;
  className?: string;
}

export const ExplicitBadge: React.FC<ExplicitBadgeProps> = ({
  variant = 'auto',
  title = 'Explicit Content',
  className = '',
}) => {
  const paletteClass =
    variant === 'on-dark'
      ? 'border-white/25 bg-white/15 text-white/90'
      : 'border-zinc-400/45 bg-zinc-200/80 text-zinc-700 dark:border-white/25 dark:bg-white/15 dark:text-white/85';

  return (
    <span
      title={title}
      aria-label={title}
      className={`inline-flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-[4px] border px-1 text-[10px] font-bold leading-none tracking-tight select-none ${paletteClass} ${className}`}
    >
      E
    </span>
  );
};
