'use client'

import { useState } from 'react'
import { Copy, Check } from 'lucide-react'
import { cn, copyToClipboard } from '@/lib/utils'

interface CopyButtonProps {
  text: string
  className?: string
  size?: 'sm' | 'md'
  variant?: 'icon' | 'button'
  label?: string
}

export function CopyButton({
  text,
  className,
  size = 'sm',
  variant = 'icon',
  label = 'Copy',
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    await copyToClipboard(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  if (variant === 'button') {
    return (
      <button
        onClick={handleCopy}
        className={cn(
          'btn-secondary',
          copied && 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10',
          className
        )}
      >
        {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
        {copied ? 'Copied!' : label}
      </button>
    )
  }

  return (
    <button
      onClick={handleCopy}
      className={cn(
        'flex items-center justify-center rounded-md transition-all duration-150',
        size === 'sm' ? 'w-7 h-7' : 'w-8 h-8',
        copied
          ? 'text-emerald-400 bg-emerald-500/10'
          : 'text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))] hover:bg-[hsl(var(--accent))]',
        className
      )}
      title={copied ? 'Copied!' : 'Copy'}
    >
      {copied ? (
        <Check className={cn(size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4')} />
      ) : (
        <Copy className={cn(size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4')} />
      )}
    </button>
  )
}
