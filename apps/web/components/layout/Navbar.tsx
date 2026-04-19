'use client'

import { useEffect, useState } from 'react'
import { Bell, Sun, Moon, X, Menu } from 'lucide-react'
import { useTheme } from '@/components/providers/ThemeProvider'
import { cn } from '@/lib/utils'
import { me } from '@/lib/api'

export function Navbar({
  title,
  onOpenMobileMenu,
}: {
  title?: string
  onOpenMobileMenu?: () => void
}) {
  const { theme, toggleTheme } = useTheme()
  const [showNotifs, setShowNotifs] = useState(false)
  const [email, setEmail] = useState('user@trimly.io')

  useEffect(() => {
    me().then((res) => setEmail(res.user.email)).catch(() => {})
  }, [])

  const unreadCount = 1
  const mockNotifications = [
    { id: '1', title: 'Live mode enabled', message: 'Frontend connected to backend APIs.', time: 'now', type: 'success' as const, read: false },
  ]

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[hsl(var(--border))] bg-[hsl(var(--card))/0.9] px-4 backdrop-blur-xl md:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {onOpenMobileMenu && (
          <button
            type="button"
            className="btn-ghost -ml-1 h-9 w-9 shrink-0 p-0 md:hidden"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
          >
            <Menu className="h-5 w-5" />
          </button>
        )}
        {title ? (
          <h1 className="truncate text-sm font-semibold text-[hsl(var(--foreground))]">{title}</h1>
        ) : (
          <span className="truncate font-semibold text-[hsl(var(--foreground))] md:hidden">Trimly</span>
        )}
      </div>

      {/* Right actions */}
      <div className="flex items-center gap-2">
        {/* Theme toggle */}
        <button
          onClick={toggleTheme}
          className="btn-ghost w-8 h-8 p-0 justify-center"
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4" />
          ) : (
            <Moon className="w-4 h-4" />
          )}
        </button>

        {/* Notifications */}
        <div className="relative">
          <button
            onClick={() => setShowNotifs(!showNotifs)}
            className="btn-ghost w-8 h-8 p-0 justify-center relative"
            title="Notifications"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-brand-600 text-[10px] font-bold text-white">
                {unreadCount}
              </span>
            )}
          </button>

          {showNotifs && (
            <div className="card-premium absolute right-0 top-10 z-50 w-80 shadow-xl animate-in">
              <div className="flex items-center justify-between border-b border-[hsl(var(--border))] px-4 py-3">
                <span className="font-semibold text-sm">Notifications</span>
                <button onClick={() => setShowNotifs(false)} className="btn-ghost w-6 h-6 p-0 justify-center">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="max-h-72 divide-y divide-[hsl(var(--border))] overflow-y-auto">
                {mockNotifications.map((n) => (
                  <div
                    key={n.id}
                    className={cn(
                      'px-4 py-3 transition-colors',
                      !n.read && 'bg-brand-600/5'
                    )}
                  >
                    <div className="flex items-start gap-2">
                      <div
                        className={cn(
                          'w-1.5 h-1.5 rounded-full mt-1.5 shrink-0',
                          n.type === 'success' ? 'bg-emerald-400' : 'bg-violet-400'
                        )}
                      />
                      <div>
                        <p className="text-sm font-medium">{n.title}</p>
                        <p className="mt-0.5 text-xs text-[hsl(var(--muted-foreground))]">{n.message}</p>
                        <p className="mt-1 text-[10px] text-[hsl(var(--muted-foreground))]">{n.time}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="h-5 w-px bg-[hsl(var(--border))]" />

        {/* User email */}
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[hsl(var(--brand))] text-xs font-semibold text-white">
            R
          </div>
          <span className="hidden text-xs font-medium sm:block">
            {email}
          </span>
        </div>
      </div>
    </header>
  )
}
