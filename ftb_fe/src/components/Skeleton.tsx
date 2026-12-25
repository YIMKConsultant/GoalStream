import React from 'react';

/**
 * Loading placeholders shaped like the content they stand in for, so the page
 * assembles instead of appearing. Each one is aria-hidden and the container
 * carries the live region — a screen reader hears "loading matches", not
 * forty empty boxes.
 */

export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`skeleton ${className}`} />;
}

export function SkeletonGroup({ label = 'Loading', children }: { label?: string; children: React.ReactNode }) {
  return (
    <div role="status" aria-busy="true" aria-label={label}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

/** Mirrors components/MatchCard.tsx: two crests, two names, a score. */
export function MatchCardSkeleton() {
  return (
    <div aria-hidden="true" className="card p-5 min-h-[168px]">
      <div className="flex items-center justify-between mb-5">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-4 w-14 rounded-full" />
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        {[0, 1, 2].map(i => i === 1 ? (
          <Skeleton key={i} className="h-7 w-14" />
        ) : (
          <div key={i} className="flex flex-col items-center gap-2">
            <Skeleton className="h-12 w-12 rounded-full" />
            <Skeleton className="h-3.5 w-20" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function MatchGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <SkeletonGroup label="Loading matches">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
        {Array.from({ length: count }).map((_, i) => <MatchCardSkeleton key={i} />)}
      </div>
    </SkeletonGroup>
  );
}

/** Mirrors components/MatchRow.tsx: pill, two names, score, button. */
export function MatchRowSkeleton() {
  return (
    <div aria-hidden="true" className="card flex items-center gap-3 p-4">
      <Skeleton className="h-5 w-14 rounded-full shrink-0" />
      <Skeleton className="h-4 flex-1 max-w-[260px]" />
      <Skeleton className="h-6 w-12 ml-auto" />
      <Skeleton className="h-8 w-20 rounded-lg" />
    </div>
  );
}

export function MatchListSkeleton({ count = 6 }: { count?: number }) {
  return (
    <SkeletonGroup label="Loading matches">
      <div className="space-y-3">
        {Array.from({ length: count }).map((_, i) => <MatchRowSkeleton key={i} />)}
      </div>
    </SkeletonGroup>
  );
}

export function LeagueGridSkeleton({ count = 12 }: { count?: number }) {
  return (
    <SkeletonGroup label="Loading leagues">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
        {Array.from({ length: count }).map((_, i) => (
          <div key={i} aria-hidden="true" className="card p-5 flex items-center gap-4">
            <Skeleton className="h-11 w-11 rounded-xl shrink-0" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
            <Skeleton className="h-8 w-16 rounded-lg" />
          </div>
        ))}
      </div>
    </SkeletonGroup>
  );
}

/** A generic table placeholder. */
export function TableSkeleton({ rows = 10, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <SkeletonGroup label="Loading table">
      <div className="card p-4 space-y-3">
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="flex items-center gap-3">
            <Skeleton className="h-4 w-5 shrink-0" />
            <Skeleton className="h-6 w-6 rounded-full shrink-0" />
            <Skeleton className="h-4 flex-1 max-w-[180px]" />
            <div className="ml-auto flex gap-4">
              {Array.from({ length: cols }).map((_, c) => <Skeleton key={c} className="h-4 w-6" />)}
            </div>
          </div>
        ))}
      </div>
    </SkeletonGroup>
  );
}

/** Mirrors the player: a 16:9 stage with a control strip under it. */
export function PlayerSkeleton() {
  return (
    <SkeletonGroup label="Loading stream">
      <div className="space-y-3">
        <Skeleton className="aspect-video w-full rounded-xl" />
        <div className="flex gap-3">
          <Skeleton className="h-9 w-28 rounded-lg" />
          <Skeleton className="h-9 w-24 rounded-lg" />
          <Skeleton className="h-9 w-20 rounded-lg ml-auto" />
        </div>
      </div>
    </SkeletonGroup>
  );
}
