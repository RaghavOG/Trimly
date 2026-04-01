'use client'

import { useEffect, useState } from 'react'
import { Bell, Sun, Moon, Copy, Check, ChevronDown, X } from 'lucide-react'
import { useTheme } from '@/components/providers/ThemeProvider'
import { cn, copyToClipboard } from '@/lib/utils'
import { getToken, me } from '@/lib/api'

export function Navbar({ title }: { title?: string }) {
  const { theme, toggleTheme } = useTheme()
  const [copied, setCopied] = useState(false)
  const [showNotifs, setShowNotifs] = useState(false)
  const [showApiKey, setShowApiKey] = useState(false)
  const [email, setEmail] = useState('user@trimly.io')

  useEffect(() => {
    me().then((res) => setEmail(res.user.email)).catch(() => {})
  }, [])

  const tokenPreview = getToken()
  const unreadCount = 1
  const mockNotifications = [
    { id: '1', title: 'Live mode enabled', message: 'Frontend connected to backend APIs.', time: 'now', type: 'success' as const, read: false },
  ]

  async function handleCopyApiKey() {
    await copyToClipboard(tokenPreview || 'no-token')
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between h-14 px-6 bg-[hsl(var(--background)/0.8)] backdrop-blur-xl border-b border-[hsl(var(--border))]">
      {/* Page title */}
      <div>
        {title && (
          <h1 className="text-sm font-semibold text-[hsl(var(--foreground))]">{title}</h1>
        )}
      </div>

      {/* Right actions */}
      <div className="flex items-center gap-2">
        {/* API Key */}
        <div className="relative hidden md:flex items-center">
          <button
            onClick={() => setShowApiKey(!showApiKey)}
            className="btn-ghost text-xs gap-1.5 h-8 px-3"
          >
            <span className="font-mono text-[hsl(var(--muted-foreground))]">
              {showApiKey ? tokenPreview || 'no-token' : 'jwt_••••••••••••'}
            </span>
            <ChevronDown className="w-3 h-3" />
          </button>
          <button
            onClick={handleCopyApiKey}
            className={cn(
              'flex items-center justify-center w-7 h-7 rounded-md transition-all duration-150',
              copied
                ? 'text-emerald-400 bg-emerald-500/10'
                : 'text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))] hover:bg-[hsl(var(--accent))]'
            )}
            title="Copy API Key"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className="h-5 w-px bg-[hsl(var(--border))] hidden md:block" />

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
              <span className="absolute -top-0.5 -right-0.5 w-4 h-4 bg-brand-600 rounded-full text-[10px] text-white flex items-center justify-center font-bold">
                {unreadCount}
              </span>
            )}
          </button>

          {showNotifs && (
            <div className="absolute right-0 top-10 w-80 card shadow-xl z-50 animate-in">
              <div className="flex items-center justify-between px-4 py-3 border-b border-[hsl(var(--border))]">
                <span className="font-semibold text-sm">Notifications</span>
                <button onClick={() => setShowNotifs(false)} className="btn-ghost w-6 h-6 p-0 justify-center">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-[hsl(var(--border))]">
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
                          n.type === 'success' ? 'bg-emerald-400' : 'bg-brand-400'
                        )}
                      />
                      <div>
                        <p className="text-sm font-medium text-[hsl(var(--foreground))]">{n.title}</p>
                        <p className="text-xs text-[hsl(var(--muted-foreground))] mt-0.5">{n.message}</p>
                        <p className="text-[10px] text-[hsl(var(--muted-foreground))] mt-1">{n.time}</p>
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
          <div className="w-7 h-7 rounded-full bg-gradient-to-br from-brand-500 to-blue-600 flex items-center justify-center text-white text-xs font-semibold">
            R
          </div>
          <span className="hidden sm:block text-xs font-medium text-[hsl(var(--foreground))]">
            {email}
          </span>
        </div>
      </div>
    </header>
  )
}
