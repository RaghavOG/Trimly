'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Search,
  ExternalLink,
  Trash2,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  QrCode,
  Link2,
  ArrowUpDown,
  Calendar,
  MousePointerClick,
} from 'lucide-react';
import { CopyButton } from '@/components/ui/CopyButton';
import { QRCodeModal } from '@/components/ui/QRCodeModal';
import { cn, buildShortUrl, formatDate, formatNumber, isExpired, truncate } from '@/lib/utils';
import { deleteLink, listLinks, type LinkItem } from '@/lib/api';

const PAGE_SIZE = 5;

export default function MyLinksPage() {
  const [links, setLinks] = useState<LinkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState<'clicks' | 'createdAt'>('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [qrLink, setQrLink] = useState<{ code: string; url: string } | null>(null);

  useEffect(() => {
    let mounted = true;
    async function load() {
      try {
        setLoading(true);
        const data = await listLinks({ limit: 100, offset: 0 });
        if (mounted) setLinks(data.items);
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Failed to load links');
      } finally {
        if (mounted) setLoading(false);
      }
    }
    void load();
    return () => {
      mounted = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return links.filter(
      (l) => l.shortCode.toLowerCase().includes(q) || l.longUrl.toLowerCase().includes(q),
    );
  }, [search, links]);

  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) => {
      if (sortKey === 'clicks') {
        return sortDir === 'desc' ? b.clicks - a.clicks : a.clicks - b.clicks;
      }
      return sortDir === 'desc'
        ? new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        : new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });
  }, [filtered, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const paginated = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  function toggleSort(key: 'clicks' | 'createdAt') {
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
    setPage(1);
  }

  async function onDelete(shortCode: string) {
    try {
      await deleteLink(shortCode);
      setLinks((prev) => prev.filter((x) => x.shortCode !== shortCode));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete link');
    }
  }

  return (
    <div className="space-y-5 animate-in">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[hsl(var(--foreground))]">My Links</h1>
          <p className="text-sm text-[hsl(var(--muted-foreground))] mt-1">
            {links.length} links ·{' '}
            {links.filter((l) => l.status === 'active' && !isExpired(l.expiresAt)).length} active
          </p>
        </div>
        <a href="/dashboard/create" className="btn-primary">
          <Link2 className="w-4 h-4" />
          Create Link
        </a>
      </div>
      {error && (
        <div className="px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
          {error}
        </div>
      )}

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[hsl(var(--muted-foreground))]" />
        <input
          type="text"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search by short code or destination URL..."
          className="input pl-10"
        />
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-[hsl(var(--border))]">
              <tr>
                <th className="text-left px-4 py-3 text-xs font-semibold text-[hsl(var(--muted-foreground))] uppercase tracking-wider">
                  Short URL
                </th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-[hsl(var(--muted-foreground))] uppercase tracking-wider hidden md:table-cell">
                  Destination
                </th>
                <th
                  className="text-right px-4 py-3 text-xs font-semibold text-[hsl(var(--muted-foreground))] uppercase tracking-wider cursor-pointer select-none hover:text-[hsl(var(--foreground))] transition-colors"
                  onClick={() => toggleSort('clicks')}
                >
                  <span className="inline-flex items-center gap-1">
                    <MousePointerClick className="w-3 h-3" />
                    Clicks
                    <ArrowUpDown className="w-3 h-3 opacity-50" />
                  </span>
                </th>
                <th
                  className="text-right px-4 py-3 text-xs font-semibold text-[hsl(var(--muted-foreground))] uppercase tracking-wider cursor-pointer select-none hover:text-[hsl(var(--foreground))] transition-colors hidden sm:table-cell"
                  onClick={() => toggleSort('createdAt')}
                >
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    Created
                    <ArrowUpDown className="w-3 h-3 opacity-50" />
                  </span>
                </th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-[hsl(var(--muted-foreground))] uppercase tracking-wider hidden lg:table-cell">
                  Expiry
                </th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-[hsl(var(--muted-foreground))] uppercase tracking-wider">
                  Status
                </th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-[hsl(var(--muted-foreground))] uppercase tracking-wider">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[hsl(var(--border)/0.5)]">
              {loading ? (
                <tr>
                  <td
                    colSpan={7}
                    className="text-center py-12 text-[hsl(var(--muted-foreground))] text-sm"
                  >
                    Loading links...
                  </td>
                </tr>
              ) : paginated.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="text-center py-12 text-[hsl(var(--muted-foreground))] text-sm"
                  >
                    No links found matching "{search}"
                  </td>
                </tr>
              ) : (
                paginated.map((link) => {
                  const expired = isExpired(link.expiresAt);
                  const active = link.status === 'active' && !expired;
                  const shortUrl = buildShortUrl(link.shortCode);
                  return (
                    <tr key={link.shortCode} className="table-row-hover">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-brand-400 text-xs">{shortUrl}</span>
                          <CopyButton text={shortUrl} size="sm" />
                        </div>
                      </td>
                      <td className="px-4 py-3.5 hidden md:table-cell">
                        <span
                          className="text-xs text-[hsl(var(--muted-foreground))] block max-w-[220px] truncate"
                          title={link.longUrl}
                        >
                          {truncate(link.longUrl, 50)}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <span className="text-sm font-semibold text-[hsl(var(--foreground))]">
                          {formatNumber(link.clicks)}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right hidden sm:table-cell">
                        <span className="text-xs text-[hsl(var(--muted-foreground))]">
                          {formatDate(link.createdAt)}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right hidden lg:table-cell">
                        <span className="text-xs text-[hsl(var(--muted-foreground))]">
                          {link.expiresAt ? formatDate(link.expiresAt) : '—'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <span className={cn(active ? 'badge-green' : 'badge-red')}>
                          {active ? 'Active' : 'Expired'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-1">
                          <a
                            href={shortUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-ghost w-7 h-7 p-0 justify-center"
                            title="Open link"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                          <a
                            href={`/dashboard/analytics?code=${link.shortCode}`}
                            className="btn-ghost w-7 h-7 p-0 justify-center"
                            title="View stats"
                          >
                            <BarChart3 className="w-3.5 h-3.5" />
                          </a>
                          <button
                            onClick={() => setQrLink({ code: link.shortCode, url: link.longUrl })}
                            className="btn-ghost w-7 h-7 p-0 justify-center"
                            title="QR Code"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => onDelete(link.shortCode)}
                            className="btn-ghost w-7 h-7 p-0 justify-center text-red-400 hover:text-red-300 hover:bg-red-500/10"
                            title="Delete link"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between px-4 py-3 border-t border-[hsl(var(--border))]">
          <span className="text-xs text-[hsl(var(--muted-foreground))]">
            Showing {Math.min((page - 1) * PAGE_SIZE + 1, sorted.length)}–
            {Math.min(page * PAGE_SIZE, sorted.length)} of {sorted.length}
          </span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="btn-ghost w-7 h-7 p-0 justify-center disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
              <button
                key={p}
                onClick={() => setPage(p)}
                className={cn(
                  'w-7 h-7 text-xs rounded-md transition-colors',
                  p === page
                    ? 'bg-brand-600 text-white font-semibold'
                    : 'btn-ghost p-0 justify-center',
                )}
              >
                {p}
              </button>
            ))}
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              className="btn-ghost w-7 h-7 p-0 justify-center disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* QR Modal */}
      {qrLink && (
        <QRCodeModal
          shortCode={qrLink.code}
          longUrl={qrLink.url}
          isOpen={!!qrLink}
          onClose={() => setQrLink(null)}
        />
      )}
    </div>
  );
}
