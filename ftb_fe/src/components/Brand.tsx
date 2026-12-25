import React from 'react';
import { Link } from 'react-router-dom';
// Sized for the largest place each is shown at 3x (the originals are 6250px
// wide, 12–14 MB). width/height give the box its shape before the file arrives.
import markImg from '../assets/goalstream-mark.webp';
import lockupDarkImg from '../assets/goalstream-logo-dark.webp';

/**
 * The GoalStream identity, in the two forms the app needs.
 *
 * The mark (ball + trail + goal) is the artwork itself; the wordmark is set as
 * text rather than cropped from the image so it stays sharp at every size and
 * picks up the theme's gradient.
 */

type Size = 'sm' | 'md' | 'lg';

const SIZES: Record<Size, { mark: string; text: string; stacked: string }> = {
  sm: { mark: 'h-7 w-auto',  text: 'text-lg',                 stacked: 'h-16 w-auto' },
  md: { mark: 'h-9 w-auto',  text: 'text-2xl',                stacked: 'h-24 w-auto' },
  lg: { mark: 'h-12 w-auto', text: 'text-3xl sm:text-[34px]', stacked: 'h-28 w-auto' },
};

export function Wordmark({ size = 'md' }: { size?: Size }) {
  return (
    <span className={`font-extrabold tracking-tight leading-none ${SIZES[size].text}`}>
      <span className="text-white">Goal</span>
      <span className="wordmark-accent">Stream</span>
    </span>
  );
}

/** Mark + wordmark. `stacked` puts the words under the mark. */
export function Logo({ size = 'md', stacked = false, className = '' }: { size?: Size; stacked?: boolean; className?: string }) {
  if (stacked) {
    return (
      <div className={`flex flex-col items-center gap-3 ${className}`}>
        <img src={lockupDarkImg} alt="GoalStream" width={448} height={336} className={SIZES[size].stacked} draggable={false} />
      </div>
    );
  }
  return (
    <span className={`flex items-center gap-2.5 min-w-0 ${className}`}>
      <img src={markImg} alt="" width={192} height={144} className={SIZES[size].mark} draggable={false} />
      <Wordmark size={size} />
    </span>
  );
}

/** The clickable brand used in the sidebar and the mobile header. */
export function BrandLink({ size = 'md', className = '', onClick }: { size?: Size; className?: string; onClick?: () => void }) {
  return (
    <Link to="/" onClick={onClick} className={`min-w-0 ${className}`} title="GoalStream">
      <Logo size={size} />
    </Link>
  );
}
