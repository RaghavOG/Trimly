'use client';

import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, RefreshCw, Search } from 'lucide-react';
import {
  adminApi,
  type AdminLink,
  type AdminOverview,
  type AdminUser,
  type AuditRow,
  type BlockRule,
  type HealthReport,
  type LinkStatus,
  type TopLink,
} from '@/lib/api';
import { Badge, BarChart, Pager, Stat, muted, timeAgo } from './ui';

const SHORT_BASE = process.env.NEXT_PUBLIC_SHORT_BASE ?? 'http://localhost:8080';
const fmt = (n: number) => n.toLocaleString();

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function statusTone(s: string): 'good' | 'bad' | 'warn' | 'neutral' {
  return s === 'active' ? 'good' : s === 'disabled' ? 'warn' : s === 'deleted' ? 'bad' : 'neutral';
}

export function OverviewPanel() {
  const [o, setO] = useState<AdminOverview | null>(null);
  const [daily, setDaily] = useState<Array<{ day: string; clicks: number }>>([]);
  const [top, setTop] = useState<TopLink[]>([]);
  const [err, setErr] = useState('');

  const load = useCallback(() => {
    Promise.all([adminApi.overview(), adminApi.timeseries(14), adminApi.topLinks(8, 30)])
      .then(([ov, ts, tl]) => {
        setO(ov);
        setDaily(ts.daily);
        setTop(tl.items);
        setErr('');
      })
      .catch((e) => setErr(e instanceof Error ? e.message : 'Failed to load'));
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);

  if (err) return <p className="text-red-400">{err}</p>;
  if (!o) return <p className={muted}>Loading…</p>;
  return (
    <div className="space-y-6">
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Users"
          value={fmt(o.users)}
          hint={`+${fmt(o.usersToday)} in 24h · ${o.admins} admin(s)`}
        />
        <Stat label="Links" value={fmt(o.totalLinks)} hint={`+${fmt(o.linksToday)} in 24h`} />
        <Stat label="Clicks (all time)" value={fmt(o.totalClicks)} />
        <Stat label="Clicks today" value={fmt(o.clicksToday)} />
        <Stat label="Active" value={fmt(o.activeLinks)} tone="good" />
        <Stat
          label="Disabled"
          value={fmt(o.disabledLinks)}
          tone={o.disabledLinks ? 'warn' : undefined}
        />
        <Stat label="Deleted" value={fmt(o.deletedLinks)} />
        <Stat label="Expired" value={fmt(o.expiredLinks)} />
      </section>
      <section className="card p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-semibold">Clicks, last 14 days</h2>
          <span className={`text-xs ${muted}`}>auto-refreshes every 15s</span>
        </div>
        <BarChart data={daily} />
      </section>
      <section className="card p-5">
        <h2 className="mb-3 font-semibold">Top links (30 days)</h2>
        {top.length === 0 ? (
          <p className={muted}>No clicks recorded yet.</p>
        ) : (
          <table className="w-full text-sm">
            <tbody>
              {top.map((t, i) => (
                <tr key={t.shortCode} className="border-t border-[hsl(var(--border))]">
                  <td className={`w-8 py-2 ${muted}`}>{i + 1}</td>
                  <td className="py-2 font-mono">{t.shortCode}</td>
                  <td className={`max-w-[28rem] truncate py-2 ${muted}`}>{t.longUrl}</td>
                  <td className="py-2 text-right tabular-nums">{fmt(t.clicks)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

export function LinksPanel({ onChanged }: { onChanged: () => void }) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<{ total: number; items: AdminLink[] }>({ total: 0, items: [] });
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const q = useDebounced(search);
  const limit = 15;

  const load = useCallback(() => {
    adminApi
      .links(q, status, offset, limit)
      .then((d) => {
        setData(d);
        setErr('');
      })
      .catch((e) => setErr(e instanceof Error ? e.message : 'Failed to load'));
  }, [q, status, offset]);
  useEffect(load, [load]);
  useEffect(() => setOffset(0), [q, status]);

  async function change(code: string, next: LinkStatus) {
    if (next === 'deleted' && !window.confirm(`Delete ${code}? Its short URL will stop working.`))
      return;
    setBusy(code);
    try {
      await adminApi.setLinkStatus(code, next);
      load();
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="card p-5">
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-[16rem] flex-1">
          <Search className={`absolute left-3 top-3 h-4 w-4 ${muted}`} />
          <input
            className="input pl-9"
            placeholder="Search code, URL or owner email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select className="input w-40" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="disabled">Disabled</option>
          <option value="deleted">Deleted</option>
        </select>
        <button className="btn-secondary" onClick={load}>
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>
      {err ? <p className="mb-3 text-sm text-red-400">{err}</p> : null}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className={`text-left text-xs uppercase ${muted}`}>
            <tr>
              <th className="pb-2">Code</th>
              <th className="pb-2">Destination</th>
              <th className="pb-2">Owner</th>
              <th className="pb-2 text-right">Clicks</th>
              <th className="pb-2">Status</th>
              <th className="pb-2">Created</th>
              <th className="pb-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((l) => (
              <tr key={l.shortCode} className="border-t border-[hsl(var(--border))]">
                <td className="py-2 font-mono">
                  <a
                    className="inline-flex items-center gap-1 hover:underline"
                    href={`${SHORT_BASE}/${l.shortCode}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {l.shortCode}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </td>
                <td className={`max-w-[18rem] truncate py-2 ${muted}`} title={l.longUrl}>
                  {l.longUrl}
                </td>
                <td className="py-2">{l.owner ?? '—'}</td>
                <td className="py-2 text-right tabular-nums">{fmt(l.clicks)}</td>
                <td className="py-2">
                  <Badge tone={statusTone(l.status)}>{l.status}</Badge>
                  {l.expiresAt && new Date(l.expiresAt) < new Date() ? (
                    <span className="ml-1">
                      <Badge tone="warn">expired</Badge>
                    </span>
                  ) : null}
                </td>
                <td className={`py-2 ${muted}`}>{timeAgo(l.createdAt)}</td>
                <td className="py-2 text-right">
                  <div className="flex justify-end gap-2">
                    {l.status === 'active' ? (
                      <button
                        className="btn-secondary"
                        disabled={busy === l.shortCode}
                        onClick={() => change(l.shortCode, 'disabled')}
                      >
                        Disable
                      </button>
                    ) : (
                      <button
                        className="btn-secondary"
                        disabled={busy === l.shortCode}
                        onClick={() => change(l.shortCode, 'active')}
                      >
                        Enable
                      </button>
                    )}
                    {l.status !== 'deleted' ? (
                      <button
                        className="btn-secondary text-red-400"
                        disabled={busy === l.shortCode}
                        onClick={() => change(l.shortCode, 'deleted')}
                      >
                        Delete
                      </button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
            {data.items.length === 0 ? (
              <tr>
                <td colSpan={7} className={`py-8 text-center ${muted}`}>
                  No links match.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <Pager offset={offset} total={data.total} limit={limit} onChange={setOffset} />
    </div>
  );
}

export function UsersPanel({ me }: { me: string }) {
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<{ total: number; items: AdminUser[] }>({ total: 0, items: [] });
  const [err, setErr] = useState('');
  const q = useDebounced(search);
  const limit = 15;

  const load = useCallback(() => {
    adminApi
      .users(q, offset, limit)
      .then((d) => {
        setData(d);
        setErr('');
      })
      .catch((e) => setErr(e instanceof Error ? e.message : 'Failed to load'));
  }, [q, offset]);
  useEffect(load, [load]);
  useEffect(() => setOffset(0), [q]);

  async function toggle(u: AdminUser) {
    const verb = u.isAdmin ? 'Remove admin access from' : 'Grant admin access to';
    if (!window.confirm(`${verb} ${u.email}?`)) return;
    try {
      await adminApi.setUserAdmin(u.id, !u.isAdmin);
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Action failed');
    }
  }

  return (
    <div className="card p-5">
      <div className="relative mb-4">
        <Search className={`absolute left-3 top-3 h-4 w-4 ${muted}`} />
        <input
          className="input pl-9"
          placeholder="Search name or email"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {err ? <p className="mb-3 text-sm text-red-400">{err}</p> : null}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className={`text-left text-xs uppercase ${muted}`}>
            <tr>
              <th className="pb-2">User</th>
              <th className="pb-2 text-right">Links</th>
              <th className="pb-2">Role</th>
              <th className="pb-2">Joined</th>
              <th className="pb-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((u) => (
              <tr key={u.id} className="border-t border-[hsl(var(--border))]">
                <td className="py-2">
                  <div>{u.displayName || '—'}</div>
                  <div className={`text-xs ${muted}`}>{u.email}</div>
                </td>
                <td className="py-2 text-right tabular-nums">{fmt(u.links)}</td>
                <td className="py-2">
                  {u.isAdmin ? (
                    <Badge tone="good">admin</Badge>
                  ) : (
                    <Badge tone="neutral">user</Badge>
                  )}
                </td>
                <td className={`py-2 ${muted}`}>{timeAgo(u.createdAt)}</td>
                <td className="py-2 text-right">
                  <button
                    className="btn-secondary"
                    disabled={u.email === me}
                    title={u.email === me ? 'You cannot change your own role' : ''}
                    onClick={() => toggle(u)}
                  >
                    {u.isAdmin ? 'Remove admin' : 'Make admin'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager offset={offset} total={data.total} limit={limit} onChange={setOffset} />
    </div>
  );
}

export function ActivityPanel() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [err, setErr] = useState('');
  useEffect(() => {
    adminApi
      .audit(100)
      .then((d) => setRows(d.items))
      .catch((e) => setErr(e instanceof Error ? e.message : 'Failed'));
  }, []);
  return (
    <div className="card p-5">
      <h2 className="mb-3 font-semibold">Admin audit log</h2>
      {err ? <p className="text-red-400">{err}</p> : null}
      {rows.length === 0 ? (
        <p className={muted}>
          No admin actions recorded yet. Disable a link or change a role and it appears here.
        </p>
      ) : (
        <table className="w-full text-sm">
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-[hsl(var(--border))]">
                <td className={`py-2 ${muted}`}>{timeAgo(r.at)}</td>
                <td className="py-2">{r.admin}</td>
                <td className="py-2">
                  <Badge tone="neutral">{r.action}</Badge>
                </td>
                <td className="py-2 font-mono">{r.target}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function SystemPanel() {
  const [h, setH] = useState<HealthReport | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => {
    adminApi
      .health()
      .then(setH)
      .catch((e) => setErr(e instanceof Error ? e.message : 'Health check failed'));
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [load]);
  return (
    <div className="card p-5">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-semibold">Service health</h2>
        <div className="flex items-center gap-3">
          {h ? (
            <Badge tone={h.overall === 'pass' ? 'good' : 'bad'}>
              {h.overall === 'pass' ? 'all systems operational' : 'degraded'}
            </Badge>
          ) : null}
          <button className="btn-secondary" onClick={load}>
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>
      {err ? <p className="text-red-400">{err}</p> : null}
      <table className="w-full text-sm">
        <thead className={`text-left text-xs uppercase ${muted}`}>
          <tr>
            <th className="pb-2">Component</th>
            <th className="pb-2">Status</th>
            <th className="pb-2 text-right">Latency</th>
            <th className="pb-2">Error</th>
          </tr>
        </thead>
        <tbody>
          {h?.checks.map((c) => (
            <tr key={c.name} className="border-t border-[hsl(var(--border))]">
              <td className="py-2 font-medium">{c.name}</td>
              <td className="py-2">
                <Badge tone={c.status === 'pass' ? 'good' : 'bad'}>{c.status}</Badge>
              </td>
              <td className="py-2 text-right tabular-nums">{c.latencyMs} ms</td>
              <td className={`py-2 text-xs ${muted}`}>{c.error ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {h ? (
        <p className={`mt-3 text-xs ${muted}`}>
          Checked {timeAgo(h.checkedAt)} · refreshes every 10s
        </p>
      ) : null}
    </div>
  );
}

export function BlocklistPanel() {
  const [rules, setRules] = useState<BlockRule[]>([]);
  const [kind, setKind] = useState('domain');
  const [value, setValue] = useState('');
  const [regions, setRegions] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(() => {
    adminApi
      .blocklist()
      .then((d) => setRules(d.items))
      .catch((e) => setErr(e instanceof Error ? e.message : 'Failed to load'));
  }, []);
  useEffect(load, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    try {
      await adminApi.addBlock({ kind, value, regions, reason });
      setValue('');
      setRegions('');
      setReason('');
      load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Could not add rule');
    }
  }
  async function remove(r: BlockRule) {
    if (!window.confirm(`Unblock ${r.value}?`)) return;
    await adminApi
      .removeBlock(r.id)
      .catch((e2) => setErr(e2 instanceof Error ? e2.message : 'Failed'));
    load();
  }

  return (
    <div className="space-y-5">
      <form onSubmit={add} className="card grid gap-3 p-5 md:grid-cols-[8rem_1fr_12rem_1fr_auto]">
        <select className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="domain">Domain</option>
          <option value="url">URL prefix</option>
        </select>
        <input
          className="input"
          required
          placeholder={kind === 'domain' ? 'bad-site.com' : 'https://site.com/path'}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <input
          className="input"
          placeholder="Regions e.g. IN,DE (blank = worldwide)"
          value={regions}
          onChange={(e) => setRegions(e.target.value)}
        />
        <input
          className="input"
          placeholder="Reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <button className="btn-primary" type="submit">
          Block
        </button>
      </form>
      {err ? <p className="text-sm text-red-400">{err}</p> : null}
      <div className="card p-5">
        <p className={`mb-3 text-xs ${muted}`}>
          Blocked destinations stop working for existing and new links within ~30 seconds. Region
          rules use the visitor&apos;s country from the CDN.
        </p>
        <table className="w-full text-sm">
          <thead className={`text-left text-xs uppercase ${muted}`}>
            <tr>
              <th className="pb-2">Type</th>
              <th className="pb-2">Blocked</th>
              <th className="pb-2">Where</th>
              <th className="pb-2">Reason</th>
              <th className="pb-2">Added</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.id} className="border-t border-[hsl(var(--border))]">
                <td className="py-2">
                  <Badge tone="neutral">{r.kind}</Badge>
                </td>
                <td className="max-w-[18rem] truncate py-2 font-mono">{r.value}</td>
                <td className="py-2">
                  {r.regions ? r.regions.join(', ') : <Badge tone="bad">worldwide</Badge>}
                </td>
                <td className={`py-2 ${muted}`}>{r.reason || '—'}</td>
                <td className={`py-2 ${muted}`}>{timeAgo(r.createdAt)}</td>
                <td className="py-2 text-right">
                  <button className="btn-secondary" onClick={() => remove(r)}>
                    Unblock
                  </button>
                </td>
              </tr>
            ))}
            {rules.length === 0 ? (
              <tr>
                <td colSpan={6} className={`py-8 text-center ${muted}`}>
                  Nothing blocked.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
