import React, { useEffect, useState } from 'react';
import { Bug, ChevronDown } from 'lucide-react';
import { api } from '../../lib/client.js';
import { Skeleton } from '../../components/Skeleton.js';
import { Badge, EmptyState, Section, timeAgo } from './ui.js';
import { rangeQuery, windowText, type RangeValue, type ServerRange } from './timeRange.js';

/**
 * Activity → Crashes. Crash and error reports from the Android app and the
 * website (POST /api/crash), grouped by error so one bug on many phones is
 * one row, for the window chosen at the top of the page. Kept 30 days. More than ALERT_CRASHES_PER_HOUR in an hour also
 * emails ALERT_EMAIL (server/monitor.ts).
 */

interface CrashGroup {
  signature: string;
  platform: 'android' | 'ios' | 'web';
  message: string;
  count: number;
  fatal: boolean;
  first_seen: string;
  last_seen: string;
  versions: string | null;
  stack: string | null;
}

interface Crashes { range: ServerRange | null; keep_days: number; items: CrashGroup[] }

export default function AdminCrashes({ range, tick = 0 }: { range: RangeValue; tick?: number }) {
  const [data, setData] = useState<Crashes | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const query = rangeQuery(range);

  useEffect(() => { setData(null); }, [query]);
  useEffect(() => {
    api.get<Crashes>(`/admin/crashes?${query}`).then(setData).catch(() => setData({ range: null, keep_days: 30, items: [] }));
  }, [query, tick]);

  const items = data?.items ?? null;
  const total = (items ?? []).reduce((n, c) => n + c.count, 0);
  const span = data?.range ? windowText(data.range) : '';
  const older = data?.range ? Date.now() - Date.parse(data.range.from) > data.keep_days * 86_400_000 : false;

  return (
    <Section title="Crashes" description={data
      ? `${span} · errors reported by the app and the website, grouped by cause. ${total} report${total === 1 ? '' : 's'}.${older ? ` Reports are kept ${data.keep_days} days, so older ones are no longer listed.` : ''}`
      : undefined}>
      {!items ? <Skeleton className="h-32 rounded-xl" /> : items.length === 0 ? (
        <EmptyState icon={Bug} title="No crashes in this window">Reports from the Android app and the website appear here.</EmptyState>
      ) : (
        <ul className="space-y-2">
          {items.map((c) => (
            <li key={c.signature} className="rounded-xl border border-white/8">
              <button type="button" onClick={() => setOpen(open === c.signature ? null : c.signature)} aria-expanded={open === c.signature}
                className="w-full flex items-start gap-3 px-4 py-3 text-left">
                <span className="text-lg font-black tabular-nums w-12 shrink-0">{c.count}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold break-words">{c.message}</span>
                  <span className="mt-1 flex flex-wrap gap-1.5 items-center text-xs text-white/50">
                    <Badge tone={c.platform === 'web' ? 'brand' : 'green'}>{c.platform}</Badge>
                    {c.fatal && <Badge tone="red">fatal</Badge>}
                    {c.versions && <span>v{c.versions}</span>}
                    <span>· last {timeAgo(c.last_seen)} · first {timeAgo(c.first_seen)}</span>
                  </span>
                </span>
                <ChevronDown size={18} className={`shrink-0 text-white/50 transition-transform ${open === c.signature ? 'rotate-180' : ''}`} />
              </button>
              {open === c.signature && (
                <pre className="mx-4 mb-4 max-h-80 overflow-auto rounded-lg bg-black/40 p-3 text-xs text-white/70 whitespace-pre-wrap break-words">{c.stack || 'No stack trace was sent.'}</pre>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
