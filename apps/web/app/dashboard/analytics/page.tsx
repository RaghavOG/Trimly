'use client';

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { MousePointerClick } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatNumber, cn } from '@/lib/utils';
import { getClicksTimeseries, getDashboardSummary, listLinks } from '@/lib/api';

const CustomTooltip = ({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ value: number }>;
  label?: string;
}) => {
  if (active && payload && payload.length) {
    return (
      <div className="card px-3 py-2 text-xs shadow-xl">
        <p className="text-[hsl(var(--muted-foreground))] mb-1">{label}</p>
        <p className="font-semibold text-brand-400">{formatNumber(payload[0].value)} clicks</p>
      </div>
    );
  }
  return null;
};

export default function AnalyticsPage() {
  const [summary, setSummary] = useState({
    totalClicks: 0,
    clicksToday: 0,
    activeLinks: 0,
    totalLinks: 0,
  });
  const [clicksOverTime, setClicksOverTime] = useState<Array<{ date: string; clicks: number }>>([]);
  const [topLinks, setTopLinks] = useState<Array<{ shortCode: string; clicks: number }>>([]);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      getDashboardSummary(),
      getClicksTimeseries(30),
      listLinks({ limit: 6, offset: 0, sort: 'clicks' }),
    ])
      .then(([sum, series, links]) => {
        if (!mounted) return;
        setSummary({
          totalClicks: sum.totalClicks,
          clicksToday: sum.clicksToday,
          activeLinks: sum.activeLinks,
          totalLinks: sum.totalLinks,
        });
        setClicksOverTime(
          series.daily.map((d) => ({
            date: new Date(d.day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
            clicks: d.clicks,
          })),
        );
        setTopLinks(
          [...links.items]
            .sort((a, b) => b.clicks - a.clicks)
            .slice(0, 6)
            .map((x) => ({ shortCode: x.shortCode, clicks: x.clicks })),
        );
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <div className="space-y-5 animate-in">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-[hsl(var(--foreground))]">Analytics</h1>
        <p className="text-sm text-[hsl(var(--muted-foreground))] mt-1">
          Track performance across all your links.
        </p>
      </div>

      {/* Summary Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: 'Total Clicks', value: summary.totalClicks, color: 'text-brand-400' },
          { label: 'Clicks Today', value: summary.clicksToday, color: 'text-emerald-400' },
          { label: 'Active Links', value: summary.activeLinks, color: 'text-violet-400' },
          { label: 'Total Links', value: summary.totalLinks, color: 'text-yellow-400' },
        ].map((item) => (
          <div key={item.label} className="card p-4">
            <p className="text-xs text-[hsl(var(--muted-foreground))] mb-1">{item.label}</p>
            <p className={cn('text-xl font-bold', item.color)}>{formatNumber(item.value)}</p>
          </div>
        ))}
      </div>

      {/* Clicks Over Time */}
      <div className="card p-5">
        <div className="flex items-center gap-2 mb-5">
          <MousePointerClick className="w-4 h-4 text-brand-400" />
          <h2 className="section-header mb-0">Clicks Over Time</h2>
          <span className="ml-auto text-xs badge-blue">Last 30 days</span>
        </div>
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={clicksOverTime} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
            <defs>
              <linearGradient id="clickGrad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#3b82f6" />
                <stop offset="100%" stopColor="#6366f1" />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(216 34% 22%)" vertical={false} />
            <XAxis
              dataKey="date"
              tick={{ fontSize: 11, fill: 'hsl(215 20% 55%)' }}
              axisLine={false}
              tickLine={false}
              interval={2}
            />
            <YAxis
              tick={{ fontSize: 11, fill: 'hsl(215 20% 55%)' }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v) => formatNumber(v)}
            />
            <Tooltip content={<CustomTooltip />} />
            <Line
              type="monotone"
              dataKey="clicks"
              stroke="url(#clickGrad)"
              strokeWidth={2.5}
              dot={clicksOverTime.length <= 3 ? { r: 4, fill: '#3b82f6' } : false}
              isAnimationActive={false}
              activeDot={{ r: 4, fill: '#3b82f6' }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Bottom Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Top Links */}
        <div className="card p-5 lg:col-span-3">
          <h2 className="section-header">Top Links</h2>
          <div className="space-y-3">
            {topLinks.map((r, i) => (
              <div key={r.shortCode} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2">
                    <span className="text-[hsl(var(--muted-foreground))] w-4 font-mono">
                      {i + 1}.
                    </span>
                    <span className="font-medium text-[hsl(var(--foreground))]">{r.shortCode}</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-[hsl(var(--muted-foreground))]">
                      {formatNumber(r.clicks)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
