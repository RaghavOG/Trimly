'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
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
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { me, setToken } from '@/lib/api'

const navItems = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Create Link', href: '/dashboard/create', icon: PlusCircle },
  { label: 'My Links', href: '/dashboard/links', icon: Link2 },
  { label: 'Analytics', href: '/dashboard/analytics', icon: BarChart3 },
  { label: 'Health', href: '/dashboard/health', icon: Activity },
  { label: 'Profile', href: '/dashboard/profile', icon: User },
  { label: 'Settings', href: '/dashboard/settings', icon: Settings },
]

export function Sidebar() {
  const router = useRouter()
  const pathname = usePathname()
  const [email, setEmail] = useState('user@trimly.io')

  useEffect(() => {
    me().then((res) => setEmail(res.user.email)).catch(() => {})
  }, [])

  function logout() {
    setToken('')
    router.replace('/login')
  }

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-[hsl(var(--sidebar-border))] bg-[hsl(var(--card))/0.9] backdrop-blur-xl md:flex">
      {/* Logo */}
      <div className="flex items-center gap-2.5 px-5 py-5 border-b border-[hsl(var(--sidebar-border))]">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[hsl(var(--brand))]">
          <Zap className="w-4 h-4 text-white" strokeWidth={2.5} />
        </div>
        <div>
          <span className="text-base font-bold tracking-tight">Trimly</span>
          <span className="ml-1.5 inline-flex items-center rounded border border-[hsl(var(--brand))/0.45] bg-[hsl(var(--brand))/0.12] px-1.5 py-0.5 text-[10px] font-semibold text-brand-700 dark:text-brand-300">PRO</span>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
        <div className="mb-1 px-2 pb-1">
          <span className="text-[10px] font-semibold uppercase tracking-widest text-[hsl(var(--muted-foreground))]">
            Navigation
          </span>
        </div>
        {navItems.map((item) => {
          const Icon = item.icon
          const isActive =
            item.href === '/dashboard'
              ? pathname === '/dashboard'
              : pathname.startsWith(item.href)
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all',
                isActive
                  ? 'bg-[hsl(var(--brand))/0.12] text-brand-700 dark:text-brand-300 border border-[hsl(var(--brand))/0.35]'
                  : 'text-[hsl(var(--muted-foreground))] hover:bg-[hsl(var(--accent))] hover:text-[hsl(var(--foreground))]'
              )}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="flex-1">{item.label}</span>
              {isActive && (
                <ChevronRight className="h-3.5 w-3.5 text-brand-600 opacity-70" />
              )}
            </Link>
          )
        })}
      </nav>

      {/* Footer */}
      <div className="space-y-0.5 border-t border-[hsl(var(--sidebar-border))] px-3 py-4">
        <div className="flex items-center gap-3 px-3 py-2 mb-1">
          <div className="w-8 h-8 rounded-full bg-[hsl(var(--brand))] flex items-center justify-center text-white text-xs font-semibold flex-shrink-0">
            R
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-medium">{email}</p>
            <p className="text-[10px] text-[hsl(var(--muted-foreground))]">Pro Plan</p>
          </div>
        </div>
        <button onClick={logout} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-red-400 transition hover:bg-red-500/10 hover:text-red-300">
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Logout</span>
        </button>
      </div>
    </aside>
  )
}
