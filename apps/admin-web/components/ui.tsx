'use client';

import type { ReactNode } from 'react';

export const muted = 'text-[hsl(var(--muted-foreground))]';

export function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: 'good' | 'bad' | 'warn';
}) {
  const color =
    tone === 'good'
      ? 'text-emerald-500'
      : tone === 'bad'
        ? 'text-red-400'
        : tone === 'warn'
          ? 'text-amber-500'
          : '';
  return (
    <div className="card p-4">
      <p className={`text-xs uppercase tracking-wide ${muted}`}>{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${color}`}>{value}</p>
      {hint ? <p className={`mt-1 text-xs ${muted}`}>{hint}</p> : null}
    </div>
  );
}

export function Badge({
  tone,
  children,
}: {
  tone: 'good' | 'bad' | 'warn' | 'neutral';
  children: ReactNode;
}) {
  const cls = {
    good: 'bg-emerald-500/15 text-emerald-500',
    bad: 'bg-red-500/15 text-red-400',
    warn: 'bg-amber-500/15 text-amber-500',
    neutral: 'bg-[hsl(var(--muted))] text-[hsl(var(--muted-foreground))]',
  }[tone];
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{children}</span>;
}

export function BarChart({ data }: { data: Array<{ day: string; clicks: number }> }) {
  const max = Math.max(1, ...data.map((d) => d.clicks));
  return (
    <div>
      <div className="flex h-40 items-end gap-1.5">
        {data.map((d) => (
          <div key={d.day} className="group relative flex h-full flex-1 items-end">
            <div
              className="w-full rounded-t bg-[hsl(var(--brand))]/80 transition-colors group-hover:bg-[hsl(var(--brand))]"
              style={{ height: `${Math.max(2, (d.clicks / max) * 100)}%` }}
            />
            <span className="pointer-events-none absolute -top-6 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-black/80 px-2 py-0.5 text-xs text-white group-hover:block">
              {d.day.slice(5)}: {d.clicks.toLocaleString()}
            </span>
          </div>
        ))}
      </div>
      <div className={`mt-2 flex justify-between text-xs ${muted}`}>
        <span>{data[0]?.day.slice(5)}</span>
        <span>{data[data.length - 1]?.day.slice(5)}</span>
      </div>
    </div>
  );
}

export function Pager({
  offset,
  total,
  limit,
  onChange,
}: {
  offset: number;
  total: number;
  limit: number;
  onChange: (o: number) => void;
}) {
  return (
    <div className={`mt-3 flex items-center justify-between text-sm ${muted}`}>
      <span>
        {total === 0 ? 0 : offset + 1}–{Math.min(offset + limit, total)} of {total.toLocaleString()}
      </span>
      <div className="flex gap-2">
        <button
          className="btn-secondary"
          disabled={offset === 0}
          onClick={() => onChange(Math.max(0, offset - limit))}
        >
          Previous
        </button>
        <button
          className="btn-secondary"
          disabled={offset + limit >= total}
          onClick={() => onChange(offset + limit)}
        >
          Next
        </button>
      </div>
    </div>
  );
}

export function timeAgo(iso: string) {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
