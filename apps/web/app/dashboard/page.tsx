'use client';

import { useEffect, useState } from 'react';
import {
  Link2,
  MousePointerClick,
  Zap,
  CheckCircle,
  Clock,
  TrendingUp,
  Globe,
  Monitor,
  Smartphone,
} from 'lucide-react';
import { StatsCard } from '@/components/ui/StatsCard';
import { CopyButton } from '@/components/ui/CopyButton';
import { cn, buildShortUrl, formatDate, formatNumber, isExpired, truncate } from '@/lib/utils';
import Link from 'next/link';
import { getDashboardSummary, listLinks, me, type LinkItem } from '@/lib/api';

const deviceIcon = (d: string) => {
  if (d === 'Mobile') return <Smartphone className="w-3 h-3" />;
  if (d === 'Desktop') return <Monitor className="w-3 h-3" />;
  return <Globe className="w-3 h-3" />;
};

export default function DashboardPage() {
  const [summary, setSummary] = useState({
    totalLinks: 0,
    totalClicks: 0,
    clicksToday: 0,
    activeLinks: 0,
    expiredLinks: 0,
  });
  const [recentLinks, setRecentLinks] = useState<LinkItem[]>([]);
  const [name, setName] = useState('there');
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  useEffect(() => {
    me()
      .then((r) => {
        const u = (r as { user?: { displayName?: string; email?: string } }).user;
        const n = u?.displayName?.trim() || u?.email?.split('@')[0];
        if (n) setName(n);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let mounted = true;
    Promise.all([getDashboardSummary(), listLinks({ limit: 5, offset: 0 })])
      .then(([sum, links]) => {
        if (!mounted) return;
        setSummary(sum);
        setRecentLinks(links.items);
      })
      .catch(() => {
        // Keep page usable even when one call fails.
      });
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <div className="space-y-6 animate-in">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-[hsl(var(--foreground))]">
          {greeting}, <span className="gradient-text">{name}</span> 👋
        </h1>
        <p className="text-sm text-[hsl(var(--muted-foreground))] mt-1">
          Here's what's happening with your links today.
        </p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        <StatsCard
          title="Total Links"
          value={summary.totalLinks}
          icon={Link2}
          iconColor="text-brand-400"
          iconBg="bg-brand-500/10"
        />
        <StatsCard
          title="Total Clicks"
          value={summary.totalClicks}
          icon={MousePointerClick}
          iconColor="text-violet-400"
          iconBg="bg-violet-500/10"
        />
        <StatsCard
          title="Clicks Today"
          value={summary.clicksToday}
          icon={TrendingUp}
          iconColor="text-emerald-400"
          iconBg="bg-emerald-500/10"
        />
        <StatsCard
          title="Active Links"
          value={summary.activeLinks}
          icon={CheckCircle}
          iconColor="text-emerald-400"
          iconBg="bg-emerald-500/10"
        />
        <StatsCard
          title="Expired Links"
          value={summary.expiredLinks}
          icon={Clock}
          iconColor="text-yellow-400"
          iconBg="bg-yellow-500/10"
        />
      </div>

      {/* Bottom Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Recent Links Table */}
        <div className="lg:col-span-2 card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="section-header mb-0">Recent Links</h2>
            <Link
              href="/dashboard/links"
              className="text-xs text-brand-400 hover:text-brand-300 transition-colors"
            >
              View all →
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[hsl(var(--border))]">
                  <th className="text-left py-2 px-2 text-xs font-semibold text-[hsl(var(--muted-foreground))] uppercase tracking-wider">
                    Short URL
                  </th>
                  <th className="text-left py-2 px-2 text-xs font-semibold text-[hsl(var(--muted-foreground))] uppercase tracking-wider hidden sm:table-cell">
                    Destination
                  </th>
                  <th className="text-right py-2 px-2 text-xs font-semibold text-[hsl(var(--muted-foreground))] uppercase tracking-wider">
                    Clicks
                  </th>
                  <th className="text-right py-2 px-2 text-xs font-semibold text-[hsl(var(--muted-foreground))] uppercase tracking-wider hidden md:table-cell">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[hsl(var(--border)/0.5)]">
                {recentLinks.map((link) => {
                  const expired = isExpired(link.expiresAt);
                  const shortUrl = buildShortUrl(link.shortCode);
                  return (
                    <tr key={link.shortCode} className="table-row-hover">
                      <td className="py-3 px-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-brand-400 text-xs">{shortUrl}</span>
                          <CopyButton text={shortUrl} size="sm" />
                        </div>
                      </td>
                      <td className="py-3 px-2 hidden sm:table-cell">
                        <span className="text-xs text-[hsl(var(--muted-foreground))] truncate max-w-[180px] block">
                          {truncate(link.longUrl, 40)}
                        </span>
                      </td>
                      <td className="py-3 px-2 text-right">
                        <span className="font-semibold text-xs text-[hsl(var(--foreground))]">
                          {formatNumber(link.clicks)}
                        </span>
                      </td>
                      <td className="py-3 px-2 text-right hidden md:table-cell">
                        <span
                          className={cn(
                            expired || link.status !== 'active' ? 'badge-red' : 'badge-green',
                          )}
                        >
                          {expired || link.status !== 'active' ? 'Expired' : 'Active'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Recent Link Activity */}
        <div className="card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="section-header mb-0">Latest Links</h2>
            <Zap className="w-4 h-4 text-brand-400" />
          </div>
          <div className="space-y-3">
            {recentLinks.map((link) => (
              <div
                key={link.shortCode}
                className="flex items-start gap-3 p-2.5 rounded-lg hover:bg-[hsl(var(--accent)/0.5)] transition-colors"
              >
                <div className="flex items-center justify-center w-7 h-7 rounded-full bg-brand-500/10 shrink-0">
                  {deviceIcon('Desktop')}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-brand-400 font-mono truncate">
                    {buildShortUrl(link.shortCode)}
                  </p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-[10px] text-[hsl(var(--muted-foreground))]">
                      {formatNumber(link.clicks)} clicks
                    </span>
                    <span className="text-[10px] text-[hsl(var(--muted-foreground))]">·</span>
                    <span className="text-[10px] text-[hsl(var(--muted-foreground))] truncate">
                      {truncate(link.longUrl, 24)}
                    </span>
                  </div>
                </div>
                <span className="text-[10px] text-[hsl(var(--muted-foreground))] shrink-0">
                  {formatDate(link.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
