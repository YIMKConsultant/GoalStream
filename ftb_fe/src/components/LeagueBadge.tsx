import React, { useEffect, useState } from 'react';
import { Trophy, Globe } from 'lucide-react';

/**
 * A competition's badge. Its own logo sits on a white tile (league logos are
 * drawn for light backgrounds, and many vanish on dark navy); a country flag
 * sits in the brand-tinted tile. A globe stands in for international
 * competitions and a trophy for the rest when there is no image or it fails.
 */
export default function LeagueBadge({
  logo,
  country,
  size = 'md',
  className = '',
}: {
  logo?: string;
  country?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [logo]);
  const shown = logo && !failed ? logo : '';
  const isFlag = /flagcdn\.com/.test(shown);
  const box = size === 'sm' ? 'w-6 h-6 rounded-md' : size === 'lg' ? 'w-14 h-14 rounded-2xl' : 'w-11 h-11 rounded-xl';
  const flag = size === 'sm' ? 'w-4 h-3' : size === 'lg' ? 'w-9 h-7' : 'w-7 h-5';
  const pad = size === 'sm' ? 'p-[3px]' : size === 'lg' ? 'p-2' : 'p-1.5';
  const icon = size === 'sm' ? 13 : size === 'lg' ? 26 : 20;
  const international = !country || country === 'International' || country === 'World' || /America|Asia|Africa|Europe|Oceania/.test(country);

  if (shown && !isFlag) {
    return (
      <span className={`${box} ${pad} bg-white ring-1 ring-black/5 shadow-sm flex items-center justify-center shrink-0 overflow-hidden ${className}`}>
        <img src={shown} alt="" className="w-full h-full object-contain" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      </span>
    );
  }

  return (
    <span className={`${box} bg-brand-400/15 ring-1 ring-brand-400/30 flex items-center justify-center shrink-0 overflow-hidden ${className}`}>
      {isFlag ? (
        <img src={shown} alt="" className={`${flag} object-cover rounded-[2px] shadow`} loading="lazy" onError={() => setFailed(true)} />
      ) : international ? (
        <Globe size={icon} className="text-brand-400" />
      ) : (
        <Trophy size={icon} className="text-brand-400" />
      )}
    </span>
  );
}
