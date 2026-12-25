import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, Crosshair, Ban, MailCheck, ShieldAlert, ShieldCheck, Siren, LockOpen } from 'lucide-react';
import { api } from '../../lib/client.js';
import { useToast } from '../../components/Toast.js';
import { Skeleton } from '../../components/Skeleton.js';
import { useCanEdit } from '../../lib/permissions.js';
import { Badge, EmptyState, Section, Stat, timeAgo } from './ui.js';

/**
 * Activity → Security: what the trap caught (ftb_be/server/trap.ts).
 *
 *   bait      someone requested an address only attackers try (/.env,
 *             /.git/config, /wp-login.php, …) and got a FAKE file
 *   tripwire  someone USED a fake credential from such a file — certain proof
 *             of an attacker; the token id links it to the visit that leaked it
 *   attack    an attack on the real site: password guessing, credential stuffing,
 *             admin-account attempts, floods (ftb_be/server/securityAlerts.ts)
 *   honeypot  what attackers did on the separate honeypot server (../honeypot):
 *             logins tried, shell commands, malware URLs, exploit attempts
 *
 * Both block the IP for a while. Lifting a block is a change, so it needs
 * API settings at edit; everything else here is read-only.
 */

interface SecEvent {
  id: number;
  created_at: string;
  kind: 'bait' | 'tripwire' | 'honeypot' | 'attack';
  severity: 'low' | 'high';
  token_id: string | null;
  method: string;
  path: string;
  host: string | null;
  ip: string;
  user_agent: string | null;
  detail: Record<string, unknown> | null;
}

interface Report {
  enabled: boolean;
  block_minutes: number;
  summary: { events_24h: number; bait_24h: number; tripwires_24h: number; ips_24h: number; blocked_requests_since_start: number; honeypot_24h?: number; honeypot_high_24h?: number; attacks_24h?: number };
  alert_recipients?: string[];
  blocked: { ip: string; until: string; reason: string }[];
  top_ips: { ip: string; events: number; tripwires: number; last_seen: string; paths: string | null }[];
  recent: SecEvent[];
}

const until = (iso: string) => {
  const mins = Math.max(1, Math.round((Date.parse(iso) - Date.now()) / 60_000));
  return mins >= 120 ? `${Math.round(mins / 60)} h` : `${mins} min`;
};

/** The human part of an event's detail: what was used or tried. */
function describe(e: SecEvent): string {
  const d = e.detail ?? {};
  if (e.kind === 'attack') return `${String(d.level ?? '')} · ${String(d.what ?? '')}`;
  if (e.kind === 'honeypot') {
    const list = Array.isArray(d.tried) ? (d.tried as string[]) : [];
    const tried = list.length ? ` — ${list.slice(0, 3).join(', ')}${list.length > 3 ? ', …' : ''}` : '';
    const urls = Array.isArray(d.urls) ? ` — ${(d.urls as string[]).join(' ')}` : '';
    return `${e.host ?? 'honeypot'} · ${String(d.kind ?? '')}${tried}${urls}`;
  }
  if (e.kind === 'tripwire') return String(d.via ?? 'fake credential used') + (d.username ? ` (${d.username})` : '');
  const parts = [`bait: ${d.bait ?? '?'}`];
  if (d.tried_username) parts.push(`tried user “${d.tried_username}”`);
  if (d.tried_password) parts.push(`password ${d.tried_password}`);
  if (e.token_id) parts.push('fake credentials handed out');
  return parts.join(' · ');
}

export default function AdminSecurity({ tick = 0 }: { tick?: number }) {
  const toast = useToast();
  const canUnblock = useCanEdit()('settings');
  const [data, setData] = useState<Report | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<number | null>(null);

  const load = useCallback(() => {
    api.get<Report>('/admin/security').then((r) => { setData(r); setFailed(false); }).catch(() => setFailed(true));
  }, []);
  useEffect(load, [load, tick]);

  const [testing, setTesting] = useState(false);
  const testAlert = async () => {
    setTesting(true);
    try {
      const r = await api.post<{ recipients: string[]; mail_configured: boolean }>('/admin/security/test-alert');
      if (!r.recipients.length) toast.error('No ALERT_EMAIL is set in the API settings — alerts can\'t be mailed.');
      else if (!r.mail_configured) toast.error('SMTP is not set up in the API settings — alerts can\'t be mailed.');
      else toast.success(`Test alert sent to ${r.recipients.join(', ')} — check the inbox (and spam).`);
      load();
    } catch (err) { toast.error(err); } finally { setTesting(false); }
  };

  const unblock = async (ip: string) => {
    try {
      await api.post('/admin/security/unblock', { ip });
      toast.success(`${ip} unblocked`);
      load();
    } catch (err) { toast.error(err); }
  };

  return (
    <Section
      title="Security"
      description="The trap (fake .env, .git and login pages on this site) and the honeypot server (fake SSH, databases, admin panels). Every credential they hand out is fake; using one is a tripwire. Kept 90 days; tripwires and serious honeypot events are emailed to ALERT_EMAIL at once, bait visits every 15 minutes."
    >
      {failed ? (
        <EmptyState icon={ShieldAlert} title="Security report unavailable">The API did not answer — is it updated to the version with the trap?</EmptyState>
      ) : !data ? <Skeleton className="h-40 rounded-xl" /> : (
        <div className="space-y-5">
          {!data.enabled && (
            <p className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-4 py-2.5 text-xs text-amber-200/90">The trap is switched off (TRAP_ENABLED=false in the API settings).</p>
          )}
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-white/10 bg-white/[0.03] px-4 py-2.5 text-xs text-white/60">
            <MailCheck size={15} className="shrink-0 text-brand-300" />
            <span className="flex-1 min-w-0">
              {data.alert_recipients?.length
                ? <>Attack alerts are emailed to <b className="text-white/85">{data.alert_recipients.join(', ')}</b> — urgent ones within a minute, a summary every 15 minutes.</>
                : <>No one gets attack emails: set <code>ALERT_EMAIL</code> (and SMTP) in the API settings.</>}
            </span>
            {canUnblock && (
              <button type="button" onClick={() => void testAlert()} disabled={testing} className="btn-ghost text-xs px-3 py-1.5 disabled:opacity-50">
                {testing ? 'Sending…' : 'Send test alert'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Stat icon={Siren} label="Attacks + tripwires, 24 h" value={data.summary.tripwires_24h + (data.summary.attacks_24h ?? 0)}
              tone={data.summary.tripwires_24h + (data.summary.attacks_24h ?? 0) ? 'live' : undefined}
              hint={`${data.summary.tripwires_24h} fake credentials used · ${data.summary.attacks_24h ?? 0} attacks on the site`} />
            <Stat icon={Crosshair} label="Bait + honeypot, 24 h" value={data.summary.bait_24h + (data.summary.honeypot_24h ?? 0)}
              hint={`${data.summary.ips_24h} IPs${data.summary.honeypot_high_24h ? ` · ${data.summary.honeypot_high_24h} serious on the honeypot` : ''}`} />
            <Stat icon={Ban} label="Blocked now" value={data.blocked.length} hint={`${data.block_minutes} min after bait, 24 h after a tripwire`} />
            <Stat icon={ShieldCheck} label="Requests refused" value={data.summary.blocked_requests_since_start} hint="from blocked IPs, since the API started" />
          </div>

          {data.blocked.length > 0 && (
            <div className="card p-4 hover:border-white/5">
              <h3 className="font-bold text-sm mb-2">Blocked IPs</h3>
              <ul className="divide-y divide-white/5 text-sm">
                {data.blocked.slice(0, 50).map((b) => (
                  <li key={b.ip} className="flex flex-wrap items-center gap-3 py-2">
                    <code className="font-mono text-white/85">{b.ip}</code>
                    <Badge tone={b.reason === 'tripwire' ? 'red' : 'amber'}>{b.reason}</Badge>
                    <span className="text-xs text-white/45">for {until(b.until)} more</span>
                    {canUnblock && (
                      <button type="button" onClick={() => void unblock(b.ip)} className="ml-auto text-xs text-brand-300 hover:underline flex items-center gap-1">
                        <LockOpen size={13} /> Unblock
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {data.top_ips.length > 0 && (
            <div className="card overflow-x-auto hover:border-white/5">
              <h3 className="font-bold text-sm px-4 pt-4 pb-2">Most active, 7 days</h3>
              <table className="w-full text-sm min-w-[640px]">
                <thead className="text-white/40 text-xs uppercase tracking-wide">
                  <tr className="border-b border-white/10">
                    <th className="text-left font-semibold px-4 py-2">IP</th>
                    <th className="text-right font-semibold px-4 py-2">Events</th>
                    <th className="text-right font-semibold px-4 py-2">Tripwires</th>
                    <th className="text-left font-semibold px-4 py-2">Addresses tried</th>
                    <th className="text-left font-semibold px-4 py-2">Last seen</th>
                  </tr>
                </thead>
                <tbody>
                  {data.top_ips.map((t) => (
                    <tr key={t.ip} className="border-b border-white/5 last:border-0">
                      <td className="px-4 py-2 font-mono text-xs">{t.ip}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{t.events}</td>
                      <td className={`px-4 py-2 text-right tabular-nums ${Number(t.tripwires) ? 'text-red-300 font-bold' : 'text-white/40'}`}>{t.tripwires}</td>
                      <td className="px-4 py-2 text-xs text-white/55 font-mono whitespace-pre-line">{t.paths}</td>
                      <td className="px-4 py-2 text-xs text-white/45">{timeAgo(t.last_seen)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data.recent.length === 0 ? (
            <EmptyState icon={ShieldCheck} title="Nothing caught yet">Scanners usually find a new server within days; their visits appear here.</EmptyState>
          ) : (
            <ul className="space-y-2">
              {data.recent.map((e) => (
                <li key={e.id} className={`rounded-xl border ${e.kind === 'tripwire' || e.severity === 'high' ? 'border-red-500/40 bg-red-500/5' : 'border-white/8'}`}>
                  <button type="button" onClick={() => setOpen(open === e.id ? null : e.id)} aria-expanded={open === e.id}
                    className="w-full flex items-start gap-3 px-4 py-3 text-left">
                    <Badge tone={e.kind === 'tripwire' || (e.kind === 'attack' && e.severity === 'high') ? 'red' : e.kind === 'honeypot' ? (e.severity === 'high' ? 'red' : 'brand') : 'amber'}>{e.kind === 'honeypot' || e.kind === 'attack' ? e.method.toLowerCase() : e.kind}</Badge>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-mono break-all">{e.kind === 'honeypot' || e.kind === 'attack' ? e.path : `${e.method} ${e.path}`}</span>
                      <span className="block text-xs text-white/50 mt-0.5 break-words">
                        <span className="font-mono text-white/70">{e.ip}</span> · {describe(e)} · {timeAgo(e.created_at)}
                        {e.token_id && <> · token <code className="text-white/70">{e.token_id}</code></>}
                      </span>
                    </span>
                    <ChevronDown size={18} className={`shrink-0 text-white/50 transition-transform ${open === e.id ? 'rotate-180' : ''}`} />
                  </button>
                  {open === e.id && (
                    <dl className="mx-4 mb-4 grid sm:grid-cols-[120px_1fr] gap-x-3 gap-y-1 rounded-lg bg-black/30 p-3 text-xs">
                      <dt className="text-white/40">Time</dt><dd className="font-mono">{new Date(e.created_at).toLocaleString()}</dd>
                      <dt className="text-white/40">Host</dt><dd className="font-mono break-all">{e.host ?? '—'}</dd>
                      <dt className="text-white/40">User agent</dt><dd className="font-mono break-all">{e.user_agent ?? '—'}</dd>
                      <dt className="text-white/40">Detail</dt>
                      <dd><pre className="font-mono whitespace-pre-wrap break-all text-white/70">{JSON.stringify(e.detail, null, 2)}</pre></dd>
                    </dl>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Section>
  );
}
