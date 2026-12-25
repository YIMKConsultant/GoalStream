import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Search, Trash2, Tv } from 'lucide-react';
import { api } from '../../lib/client.js';
import { useToast } from '../../components/Toast.js';
import { Skeleton } from '../../components/Skeleton.js';
import { Badge, EmptyState, Modal, Section, timeAgo, useReadOnly } from './ui.js';

/**
 * Admin → Streams: every fixture in the feed with its stream links. Add a
 * link to a match (HLS, MP4, DASH or an iframe player page), switch any link
 * off, or remove one you added. Backed by /api/admin/streams
 * (ftb_be/server/routes/streams.ts); viewers get the result at once.
 */

interface Fixture {
  id: string; home: string; away: string; league: string; kickoff: string | null;
  status: 'LIVE' | 'HT' | 'UPCOMING' | 'FINISHED';
  homeScore: number; awayScore: number;
  streams: { total: number; manual: number; disabled: number };
}

interface StreamRow {
  id: number; name: string; url: string; format: 'hls' | 'iframe' | 'mp4' | 'dash' | 'other';
  source: 'feed' | 'manual'; enabled: boolean; available: boolean; lastSeenAt: string | null;
}

const BASE = '/admin/streams';
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString([], { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'TBD');
const isLive = (f: Fixture) => f.status === 'LIVE' || f.status === 'HT';

function StreamsModal({ fixture, onClose, onChanged }: { fixture: Fixture; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const readOnly = useReadOnly();
  const [rows, setRows] = useState<StreamRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({ name: '', url: '', format: 'hls' as StreamRow['format'] });

  useEffect(() => {
    api.get<StreamRow[]>(`${BASE}/fixtures/${fixture.id}/streams`).then(setRows).catch((err) => { toast.error(err); onClose(); });
  }, [fixture.id, toast, onClose]);

  const act = async (fn: () => Promise<StreamRow[]>, done: string) => {
    setBusy(true);
    try {
      setRows(await fn());
      toast.success(done);
      onChanged();
      return true;
    } catch (err) {
      toast.error(err);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`${fixture.home} vs ${fixture.away}`}>
      <div className="space-y-4">
        <p className="text-sm text-white/55">{fixture.league} · {when(fixture.kickoff)} · <Badge tone={isLive(fixture) ? 'red' : 'neutral'}>{fixture.status}</Badge></p>

        {!rows ? <Skeleton className="h-24 rounded-xl" /> : rows.length === 0 ? (
          <p className="text-sm text-white/40">No links recorded yet. Feed links appear when the feed lists them or someone presses play.</p>
        ) : (
          <ul className="space-y-2">
            {rows.map((s) => (
              <li key={s.id} className={`rounded-lg border px-3 py-2 text-sm flex items-center gap-2 ${s.enabled ? 'border-white/10' : 'border-white/5 opacity-60'}`}>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold truncate">{s.name} <span className="text-white/40 font-normal uppercase text-[11px]">{s.format}</span></p>
                  <p className="text-[11px] text-white/35 truncate font-mono">{s.url}</p>
                </div>
                <Badge tone={s.source === 'manual' ? 'brand' : 'neutral'}>{s.source === 'manual' ? 'added' : 'feed'}</Badge>
                {s.source === 'feed' && !s.available && <Badge tone="amber">gone</Badge>}
                {readOnly ? (
                  !s.enabled && <Badge>off</Badge>
                ) : (
                  <button disabled={busy} onClick={() => act(() => api.patch(`${BASE}/streams/${s.id}`, { enabled: !s.enabled }), s.enabled ? 'Link switched off' : 'Link switched on')}
                    className="text-xs px-2 py-1 rounded bg-white/5 hover:bg-white/10">{s.enabled ? 'Disable' : 'Enable'}</button>
                )}
                {s.source === 'manual' && !readOnly && (
                  <button disabled={busy} onClick={() => act(() => api.delete(`${BASE}/streams/${s.id}`), 'Link removed')}
                    className="p-1 text-white/40 hover:text-red-300" aria-label="Remove link"><Trash2 size={15} /></button>
                )}
              </li>
            ))}
          </ul>
        )}

        {!readOnly && <form
          onSubmit={(e) => {
            e.preventDefault();
            void act(() => api.post(`${BASE}/fixtures/${fixture.id}/streams`, draft), 'Link added')
              .then((ok) => { if (ok) setDraft({ name: '', url: '', format: 'hls' }); });
          }}
          className="grid grid-cols-1 sm:grid-cols-[1fr_2fr_auto_auto] gap-2"
        >
          <input className="input text-sm" placeholder="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          <input className="input text-sm" placeholder="https://… stream or player page URL" value={draft.url} required
            onChange={(e) => setDraft({ ...draft, url: e.target.value })} />
          <select className="input text-sm" value={draft.format} onChange={(e) => setDraft({ ...draft, format: e.target.value as StreamRow['format'] })}>
            <option value="hls">HLS / M3U8</option><option value="iframe">iframe embed</option>
            <option value="mp4">MP4</option><option value="dash">DASH</option><option value="other">Other</option>
          </select>
          <button type="submit" disabled={busy || !draft.url} className="btn-solid text-sm px-3 py-2 disabled:opacity-40 flex items-center gap-1"><Plus size={15} /> Add</button>
        </form>}
        <p className="text-[11px] text-white/35">Only add streams you are licensed to show. Added links appear first for viewers; iframe links play on the website only.</p>
      </div>
    </Modal>
  );
}

type Filter = 'all' | 'live' | 'added' | 'disabled' | 'none';

export default function AdminStreams() {
  const toast = useToast();
  const [list, setList] = useState<Fixture[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Fixture | null>(null);
  const [loadedAt, setLoadedAt] = useState<string | null>(null);

  const load = useCallback(() => {
    api.get<Fixture[]>(`${BASE}/fixtures`).then((l) => { setList(l); setLoadedAt(new Date().toISOString()); }).catch((err) => toast.error(err));
  }, [toast]);

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  const close = useCallback(() => setOpen(null), []);

  const shown = useMemo(() => (list ?? [])
    .filter((f) => filter === 'all' || (filter === 'live' ? isLive(f)
      : filter === 'added' ? f.streams.manual > 0
      : filter === 'disabled' ? f.streams.disabled > 0
      : f.streams.total === 0))
    .filter((f) => !q || `${f.home} ${f.away} ${f.league}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(isLive(b)) - Number(isLive(a)) || new Date(a.kickoff ?? 0).getTime() - new Date(b.kickoff ?? 0).getTime()),
  [list, filter, q]);

  const FILTERS: [Filter, string][] = [['all', 'All'], ['live', 'Live'], ['added', 'With added links'], ['disabled', 'With switched-off links'], ['none', 'No links']];

  return (
    <Section title="Streams" description={`Every fixture in the feed and its stream links. Click a match to add a link or switch one off.${loadedAt ? ` Updated ${timeAgo(loadedAt)}.` : ''}`}>
      <div className="flex flex-wrap gap-2 mb-4">
        {FILTERS.map(([f, label]) => (
          <button key={f} onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${filter === f ? 'bg-brand-400/15 text-brand-300 ring-1 ring-brand-400/40' : 'text-white/50 hover:bg-white/5'}`}>
            {label}
          </button>
        ))}
        <div className="relative ml-auto w-full sm:w-64">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search teams or leagues…" className="input text-sm w-full pl-9" />
        </div>
      </div>

      {!list ? <Skeleton className="h-64 rounded-xl" /> : !shown.length ? (
        <EmptyState icon={Tv} title="No fixtures">Nothing matches this filter.</EmptyState>
      ) : (
        <div className="card divide-y divide-white/5 hover:border-white/5">
          {shown.map((f) => (
            <button key={f.id} onClick={() => setOpen(f)} className="w-full text-left flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 hover:bg-white/[0.03]">
              <div className="min-w-0 flex-1 basis-64">
                <p className="font-semibold text-sm truncate">
                  {isLive(f) && <span className="live-dot !w-1.5 !h-1.5 align-middle mr-1.5" />}
                  {f.home} <span className="text-white/30">vs</span> {f.away}
                </p>
                <p className="text-xs text-white/40 truncate">{f.league} · {when(f.kickoff)}</p>
              </div>
              <span className="text-sm font-black tabular-nums w-12 text-center">
                {f.status === 'UPCOMING' ? <span className="text-white/25">–</span> : `${f.homeScore}–${f.awayScore}`}
              </span>
              <span className="text-xs text-white/50 w-40 flex items-center gap-1.5">
                <Tv size={13} /> {f.streams.total} {f.streams.total === 1 ? 'link' : 'links'}
                {f.streams.manual > 0 && <Badge tone="brand">+{f.streams.manual} added</Badge>}
                {f.streams.disabled > 0 && <Badge tone="amber">{f.streams.disabled} off</Badge>}
              </span>
            </button>
          ))}
        </div>
      )}

      {open && <StreamsModal fixture={open} onClose={close} onChanged={load} />}
    </Section>
  );
}
