'use client'

import { cn, formatNumber } from '@/lib/utils'
import { LucideIcon, TrendingUp, TrendingDown } from 'lucide-react'

interface StatsCardProps {
  title: string
  value: number | string
  icon: LucideIcon
  iconColor?: string
  iconBg?: string
  trend?: { value: number; label: string }
  format?: boolean
  className?: string
}

export function StatsCard({
  title,
  value,
  icon: Icon,
  iconColor = 'text-brand-400',
  iconBg = 'bg-brand-500/10',
  trend,
  format = true,
  className,
}: StatsCardProps) {
  const displayValue = typeof value === 'number' && format ? formatNumber(value) : value
  const isPositive = trend && trend.value > 0

  return (
    <div className={cn('stat-card card-hover animate-in', className)}>
      <div className="flex items-start justify-between">
        <div className={cn('flex items-center justify-center w-10 h-10 rounded-xl', iconBg)}>
          <Icon className={cn('w-5 h-5', iconColor)} strokeWidth={1.8} />
        </div>
        {trend && (
          <div
            className={cn(
              'flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-full',
              isPositive
                ? 'text-emerald-400 bg-emerald-500/10'
                : 'text-red-400 bg-red-500/10'
            )}
          >
            {isPositive ? (
              <TrendingUp className="w-3 h-3" />
            ) : (
              <TrendingDown className="w-3 h-3" />
            )}
            {Math.abs(trend.value)}%
          </div>
        )}
      </div>

      <div>
        <p className="text-2xl font-bold text-[hsl(var(--foreground))] tracking-tight">
          {displayValue}
        </p>
        <p className="text-sm text-[hsl(var(--muted-foreground))] mt-0.5">{title}</p>
        {trend && (
          <p className="text-xs text-[hsl(var(--muted-foreground))] mt-1">{trend.label}</p>
        )}
      </div>
    </div>
  )
}
