import React from 'react';

interface VerifiedBadgeProps {
  size?: number;
  title?: string;
  className?: string;
}

export const VerifiedBadge: React.FC<VerifiedBadgeProps> = ({
  size = 15,
  title = 'Verified Artist',
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-label={title}
    className={`inline-block shrink-0 align-middle ${className}`}
  >
    <title>{title}</title>
    <circle cx="12" cy="12" r="10" fill="#38bdf8" />
    <path
      d="M8.2 12.4l2.5 2.5 5.1-5.3"
      stroke="#ffffff"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
