'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  LayoutDashboard,
  Link2,
  PlusCircle,
  BarChart3,
  Activity,
  User,
  Settings,
  LogOut,
  Zap,
  ChevronRight,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { clearSession, logout as apiLogout, me } from '@/lib/api'
import { useEffect, useState } from 'react'

export const dashboardNavItems = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Create Link', href: '/dashboard/create', icon: PlusCircle },
  { label: 'My Links', href: '/dashboard/links', icon: Link2 },
  { label: 'Analytics', href: '/dashboard/analytics', icon: BarChart3 },
  { label: 'Health', href: '/dashboard/health', icon: Activity },
  { label: 'Profile', href: '/dashboard/profile', icon: User },
  { label: 'Settings', href: '/dashboard/settings', icon: Settings },
] as const

type DashboardNavPanelProps = {
  /** Call when a nav link is activated (e.g. close mobile drawer) */
  onNavigate?: () => void
  /** Show X button to dismiss (mobile drawer) */
  onClose?: () => void
  className?: string
}

export function DashboardNavPanel({ onNavigate, onClose, className }: DashboardNavPanelProps) {
  const router = useRouter()
  const pathname = usePathname()
  const [email, setEmail] = useState('user@trimly.io')

  useEffect(() => {
    me().then((res) => setEmail(res.user.email)).catch(() => {})
  }, [])

  async function logout() {
    await apiLogout().catch(() => clearSession())
    onNavigate?.()
    router.replace('/login')
  }

  return (
    <div className={cn('flex h-full min-h-0 flex-col', className)}>
      <div className="flex items-center justify-between gap-2 border-b border-[hsl(var(--sidebar-border))] px-4 py-4 md:px-5 md:py-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[hsl(var(--brand))]">
            <Zap className="h-4 w-4 text-white" strokeWidth={2.5} />
          </div>
          <div className="min-w-0">
            <span className="text-base font-bold tracking-tight">Trimly</span>
            <span className="ml-1.5 inline-flex items-center rounded border border-[hsl(var(--brand))/0.45] bg-[hsl(var(--brand))/0.12] px-1.5 py-0.5 text-[10px] font-semibold text-brand-700 dark:text-brand-300">
              PRO
            </span>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            className="btn-ghost h-9 w-9 shrink-0 p-0 md:hidden"
            onClick={onClose}
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4">
        <div className="mb-1 px-2 pb-1">
          <span className="text-[10px] font-semibold uppercase tracking-widest text-[hsl(var(--muted-foreground))]">
            Navigation
          </span>
        </div>
        {dashboardNavItems.map((item) => {
          const Icon = item.icon
          const isActive =
            item.href === '/dashboard'
              ? pathname === '/dashboard'
              : pathname.startsWith(item.href)
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => onNavigate?.()}
              className={cn(
                'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all',
                isActive
                  ? 'border border-[hsl(var(--brand))/0.35] bg-[hsl(var(--brand))/0.12] text-brand-700 dark:text-brand-300'
                  : 'text-[hsl(var(--muted-foreground))] hover:bg-[hsl(var(--accent))] hover:text-[hsl(var(--foreground))]'
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="flex-1">{item.label}</span>
              {isActive && <ChevronRight className="h-3.5 w-3.5 text-brand-600 opacity-70" />}
            </Link>
          )
        })}
      </nav>

      <div className="space-y-0.5 border-t border-[hsl(var(--sidebar-border))] px-3 py-4">
        <div className="mb-1 flex items-center gap-3 px-3 py-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[hsl(var(--brand))] text-xs font-semibold text-white">
            R
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-medium">{email}</p>
            <p className="text-[10px] text-[hsl(var(--muted-foreground))]">Pro Plan</p>
          </div>
        </div>
        <button
          type="button"
          onClick={logout}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-red-400 transition hover:bg-red-500/10 hover:text-red-300"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span>Logout</span>
        </button>
      </div>
    </div>
  )
}
