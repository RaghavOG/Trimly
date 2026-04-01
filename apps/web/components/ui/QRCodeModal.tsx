'use client'

import { useState } from 'react'
import { X, ExternalLink, QrCode } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { cn, buildShortUrl } from '@/lib/utils'
import { CopyButton } from './CopyButton'

interface QRCodeModalProps {
  shortCode: string
  longUrl: string
  isOpen: boolean
  onClose: () => void
}

export function QRCodeModal({ shortCode, longUrl, isOpen, onClose }: QRCodeModalProps) {
  const shortUrl = buildShortUrl(shortCode)

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative card p-6 w-full max-w-sm animate-in shadow-xl">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2">
            <QrCode className="w-5 h-5 text-brand-400" />
            <h2 className="font-semibold text-[hsl(var(--foreground))]">QR Code</h2>
          </div>
          <button onClick={onClose} className="btn-ghost w-7 h-7 p-0 justify-center">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-4">
          <div className="p-4 bg-white rounded-xl shadow-sm">
            <QRCodeSVG
              value={shortUrl}
              size={180}
              bgColor="#ffffff"
              fgColor="#1e3a8a"
              level="H"
              includeMargin={false}
            />
          </div>

          <div className="w-full space-y-2">
            <p className="text-xs text-[hsl(var(--muted-foreground))] text-center">
              Scan to visit
            </p>
            <div className="flex items-center gap-2 px-3 py-2 bg-[hsl(var(--input))] rounded-lg border border-[hsl(var(--border))]">
              <span className="flex-1 text-sm font-mono text-brand-400 truncate">{shortUrl}</span>
              <CopyButton text={shortUrl} />
            </div>
            <p className="text-[11px] text-[hsl(var(--muted-foreground))] truncate text-center">{longUrl}</p>
          </div>

          <div className="flex gap-2 w-full">
            <CopyButton text={shortUrl} variant="button" label="Copy Link" className="flex-1 justify-center" />
            <a
              href={shortUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary flex-1 justify-center"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open
            </a>
          </div>
        </div>
      </div>
    </div>
  )
}
