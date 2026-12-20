'use client';

import { useState } from 'react';
import {
  Link2,
  Calendar,
  Tag,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  QrCode,
  Sparkles,
} from 'lucide-react';
import { QRCodeModal } from '@/components/ui/QRCodeModal';
import { CopyButton } from '@/components/ui/CopyButton';
import { buildShortUrl } from '@/lib/utils';
import { createShortLink } from '@/lib/api';

interface CreatedLink {
  shortCode: string;
  longUrl: string;
}

export default function CreateLinkPage() {
  const [longUrl, setLongUrl] = useState('');
  const [alias, setAlias] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [loading, setLoading] = useState(false);
  const [created, setCreated] = useState<CreatedLink | null>(null);
  const [showQR, setShowQR] = useState(false);
  const [error, setError] = useState('');

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (!longUrl) {
      setError('Please enter a URL to shorten.');
      return;
    }

    // Basic URL validation
    try {
      new URL(longUrl);
    } catch {
      setError('Please enter a valid URL (e.g. https://example.com)');
      return;
    }

    setLoading(true);
    try {
      const data = await createShortLink({
        longUrl,
        customAlias: alias || undefined,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined,
      });
      setCreated({ shortCode: data.shortCode, longUrl });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create short URL');
    } finally {
      setLoading(false);
    }
  }

  function handleReset() {
    setCreated(null);
    setLongUrl('');
    setAlias('');
    setExpiresAt('');
  }

  const shortUrl = created ? buildShortUrl(created.shortCode) : '';

  return (
    <div className="max-w-2xl mx-auto space-y-6 animate-in">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-[hsl(var(--foreground))]">Create Short Link</h1>
        <p className="text-sm text-[hsl(var(--muted-foreground))] mt-1">
          Shorten any URL with a custom alias and expiration.
        </p>
      </div>

      {!created ? (
        <form onSubmit={handleCreate} className="card p-6 space-y-5">
          {/* Long URL */}
          <div>
            <label htmlFor="longUrl" className="label">
              Destination URL *
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                <Link2 className="w-4 h-4 text-[hsl(var(--muted-foreground))]" />
              </div>
              <input
                id="longUrl"
                type="text"
                value={longUrl}
                onChange={(e) => setLongUrl(e.target.value)}
                placeholder="https://example.com/very/long/url..."
                className="input pl-10"
              />
            </div>
          </div>

          {/* Custom Alias */}
          <div>
            <label htmlFor="alias" className="label">
              Custom Alias{' '}
              <span className="text-[hsl(var(--muted-foreground))] font-normal">(optional)</span>
            </label>
            <div className="flex items-center gap-0">
              <span className="flex items-center px-3 h-[38px] bg-[hsl(var(--muted))] border border-r-0 border-[hsl(var(--border))] rounded-l-lg text-sm text-[hsl(var(--muted-foreground))] font-mono whitespace-nowrap">
                trimly.io/
              </span>
              <div className="relative flex-1">
                <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                  <Tag className="w-3.5 h-3.5 text-[hsl(var(--muted-foreground))]" />
                </div>
                <input
                  id="alias"
                  type="text"
                  value={alias}
                  onChange={(e) => setAlias(e.target.value.replace(/[^a-zA-Z0-9-_]/g, ''))}
                  placeholder="my-cool-link"
                  className="input pl-9 rounded-l-none border-l-0 focus:border-l focus:ring-2 focus:ring-brand-500/50"
                />
              </div>
            </div>
            <p className="text-xs text-[hsl(var(--muted-foreground))] mt-1">
              Only letters, numbers, hyphens and underscores. Leave empty for auto-generated.
            </p>
          </div>

          {/* Expiry Date */}
          <div>
            <label htmlFor="expiresAt" className="label">
              Expiration Date{' '}
              <span className="text-[hsl(var(--muted-foreground))] font-normal">(optional)</span>
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                <Calendar className="w-4 h-4 text-[hsl(var(--muted-foreground))]" />
              </div>
              <input
                id="expiresAt"
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="input pl-10"
                min={new Date().toISOString().slice(0, 16)}
              />
            </div>
          </div>

          {error && (
            <div className="px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full justify-center h-10"
          >
            {loading ? (
              <>
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Creating link...
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                Create Short Link
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>
      ) : (
        <div className="space-y-4 animate-in">
          {/* Success Banner */}
          <div className="card p-6 border-emerald-500/30 bg-emerald-500/5">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-emerald-500/15 flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              </div>
              <div>
                <h2 className="font-semibold text-[hsl(var(--foreground))]">Link Created!</h2>
                <p className="text-sm text-[hsl(var(--muted-foreground))]">
                  Your short link is ready to share.
                </p>
              </div>
            </div>

            {/* Short URL display */}
            <div className="bg-[hsl(var(--background))] rounded-xl border border-[hsl(var(--border))] p-4 space-y-3">
              <div>
                <p className="text-xs text-[hsl(var(--muted-foreground))] mb-1.5">Short URL</p>
                <div className="flex items-center gap-2 p-3 rounded-lg bg-[hsl(var(--input))] border border-[hsl(var(--border))]">
                  <span className="flex-1 font-mono text-brand-400 text-sm">{shortUrl}</span>
                  <CopyButton text={shortUrl} size="md" />
                </div>
              </div>
              <div>
                <p className="text-xs text-[hsl(var(--muted-foreground))] mb-1.5">Original URL</p>
                <p className="text-xs text-[hsl(var(--muted-foreground))] truncate px-1">
                  {created.longUrl}
                </p>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap gap-2 mt-4">
              <CopyButton text={shortUrl} variant="button" label="Copy Link" size="md" />
              <button type="button" onClick={() => setShowQR(true)} className="btn-secondary">
                <QrCode className="w-4 h-4" />
                QR Code
              </button>
              <a
                href={shortUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary"
              >
                <ExternalLink className="w-4 h-4" />
                Open Link
              </a>
            </div>
          </div>

          <button
            type="button"
            onClick={handleReset}
            className="btn-secondary w-full justify-center"
          >
            Create Another Link
          </button>
        </div>
      )}

      {/* QR Modal */}
      {created && (
        <QRCodeModal
          shortCode={created.shortCode}
          longUrl={created.longUrl}
          isOpen={showQR}
          onClose={() => setShowQR(false)}
        />
      )}
    </div>
  );
}
