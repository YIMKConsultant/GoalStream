import React from 'react';

/**
 * Edit a daily watch limit: -1 unlimited · 0 blocked · n matches per day.
 * With `allowDefault`, null means "use the role's limit".
 */
type Mode = 'default' | 'unlimited' | 'blocked' | 'custom';

function modeOf(v: number | null): Mode {
  if (v === null) return 'default';
  if (v === -1) return 'unlimited';
  if (v === 0) return 'blocked';
  return 'custom';
}

export function describeLimit(v: number | null | undefined, roleDefault?: number): string {
  if (v === null || v === undefined) return roleDefault === undefined ? 'Role default' : `Role default (${describeLimit(roleDefault)})`;
  if (v === -1) return 'Unlimited';
  if (v === 0) return 'Blocked';
  return `${v} ${v === 1 ? 'match' : 'matches'} / day`;
}

export default function LimitInput({ value, onChange, allowDefault = false, roleDefault, id }: {
  value: number | null;
  onChange: (v: number | null) => void;
  allowDefault?: boolean;
  roleDefault?: number;
  id?: string;
}) {
  const mode = modeOf(value);
  const setMode = (m: Mode) => {
    if (m === 'default') onChange(null);
    else if (m === 'unlimited') onChange(-1);
    else if (m === 'blocked') onChange(0);
    else onChange(value && value > 0 ? value : 1);
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select id={id} className="input w-auto py-2 text-sm" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
        {allowDefault && <option value="default">Role default{roleDefault !== undefined ? ` (${describeLimit(roleDefault)})` : ''}</option>}
        <option value="custom">Matches per day…</option>
        <option value="unlimited">Unlimited</option>
        <option value="blocked">Blocked (can't watch)</option>
      </select>
      {mode === 'custom' && (
        <input
          type="number"
          min={1}
          max={10000}
          className="input w-24 py-2 text-sm tabular-nums"
          value={value ?? 1}
          aria-label="Matches per day"
          onChange={(e) => onChange(Math.max(1, Math.min(10000, Math.floor(Number(e.target.value) || 1))))}
        />
      )}
    </div>
  );
}
