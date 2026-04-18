'use client'

import { cn } from '@/lib/utils'

export function StatusPill({ status }: { status: 'active' | 'expired' | 'healthy' | 'down' | 'degraded' }) {
  const map = {
    active: 'bg-emerald-500/20 text-emerald-400',
    healthy: 'bg-emerald-500/20 text-emerald-400',
    expired: 'bg-rose-500/20 text-rose-400',
    down: 'bg-rose-500/20 text-rose-400',
    degraded: 'bg-amber-500/20 text-amber-400',
  } as const

  return (
    <span className={cn('inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-xs font-medium', map[status])}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {status}
    </span>
  )
}
