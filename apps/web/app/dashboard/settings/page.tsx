'use client'

import { useEffect, useState } from 'react'
import {
  User, Key, Bell, Palette, Save, EyeOff, Eye, RefreshCw, Moon, Sun
} from 'lucide-react'
import { useTheme } from '@/components/providers/ThemeProvider'
import { CopyButton } from '@/components/ui/CopyButton'
import { cn } from '@/lib/utils'
import { getToken, me } from '@/lib/api'

export default function SettingsPage() {
  const { theme, toggleTheme } = useTheme()
  const [showApiKey, setShowApiKey] = useState(false)
  const [email, setEmail] = useState('user@trimly.io')
  const [name, setName] = useState('Trimly User')
  const [saved, setSaved] = useState(false)
  const token = getToken()

  useEffect(() => {
    me().then((res) => {
      setEmail(res.user.email)
      setName(res.user.email.split('@')[0] || 'Trimly User')
    }).catch(() => {})
  }, [])

  const [notifications, setNotifications] = useState({
    linkExpiry: true,
    clickMilestones: true,
    securityAlerts: true,
    weeklyReport: false,
  })

  async function handleSave() {
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6 animate-in">
      <div>
        <h1 className="text-2xl font-bold text-[hsl(var(--foreground))]">Settings</h1>
        <p className="text-sm text-[hsl(var(--muted-foreground))] mt-1">
          Manage your account, API access, and preferences.
        </p>
      </div>

      {/* Profile */}
      <section className="card p-6 space-y-4">
        <div className="flex items-center gap-2 mb-1">
          <User className="w-4 h-4 text-brand-400" />
          <h2 className="font-semibold text-[hsl(var(--foreground))]">Profile</h2>
        </div>
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-full bg-gradient-to-br from-brand-500 to-violet-600 flex items-center justify-center text-white text-xl font-bold">
            R
          </div>
          <div>
            <p className="font-medium text-[hsl(var(--foreground))]">{name}</p>
            <p className="text-sm text-[hsl(var(--muted-foreground))]">{email}</p>
            <span className="badge-blue mt-1">Pro Plan</span>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <div>
            <label className="label">Full Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="input"
            />
          </div>
          <div>
            <label className="label">Email Address</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input"
            />
          </div>
        </div>
      </section>

      {/* API Key */}
      <section className="card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Key className="w-4 h-4 text-brand-400" />
          <h2 className="font-semibold text-[hsl(var(--foreground))]">API Key</h2>
        </div>
        <p className="text-sm text-[hsl(var(--muted-foreground))]">
          Use this key to authenticate requests to the Trimly API.
        </p>
        <div className="flex items-center gap-2">
          <div className="flex-1 flex items-center gap-2 px-3 py-2 bg-[hsl(var(--input))] rounded-lg border border-[hsl(var(--border))]">
            <span className="flex-1 font-mono text-xs text-[hsl(var(--foreground))] truncate">
              {showApiKey ? token || 'no-token' : '••••••••••••••••'}
            </span>
            <button
              onClick={() => setShowApiKey(!showApiKey)}
              className="text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))] transition-colors"
            >
              {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <CopyButton text={token || 'no-token'} size="md" />
          <button className="btn-secondary" title="Regenerate API key">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
        <div className="px-3 py-2.5 bg-yellow-500/5 border border-yellow-500/20 rounded-lg">
          <p className="text-xs text-yellow-400">
            ⚠️ Keep your API key private. Regenerating it will invalidate all existing integrations.
          </p>
        </div>
      </section>

      {/* Appearance */}
      <section className="card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-brand-400" />
          <h2 className="font-semibold text-[hsl(var(--foreground))]">Appearance</h2>
        </div>
        <p className="text-sm text-[hsl(var(--muted-foreground))]">Customize how Trimly looks.</p>
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => theme === 'light' && toggleTheme()}
            className={cn(
              'p-4 rounded-xl border-2 text-left transition-all duration-150 group',
              theme === 'dark'
                ? 'border-brand-500 bg-brand-500/10'
                : 'border-[hsl(var(--border))] hover:border-[hsl(var(--muted-foreground))]'
            )}
          >
            <div className="w-8 h-8 rounded-lg bg-slate-900 flex items-center justify-center mb-3">
              <Moon className="w-4 h-4 text-brand-400" />
            </div>
            <p className="text-sm font-medium text-[hsl(var(--foreground))]">Dark Mode</p>
            <p className="text-xs text-[hsl(var(--muted-foreground))]">Easy on the eyes</p>
          </button>
          <button
            onClick={() => theme === 'dark' && toggleTheme()}
            className={cn(
              'p-4 rounded-xl border-2 text-left transition-all duration-150',
              theme === 'light'
                ? 'border-brand-500 bg-brand-500/10'
                : 'border-[hsl(var(--border))] hover:border-[hsl(var(--muted-foreground))]'
            )}
          >
            <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center mb-3">
              <Sun className="w-4 h-4 text-amber-500" />
            </div>
            <p className="text-sm font-medium text-[hsl(var(--foreground))]">Light Mode</p>
            <p className="text-xs text-[hsl(var(--muted-foreground))]">Clean and bright</p>
          </button>
        </div>
      </section>

      {/* Notifications */}
      <section className="card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-brand-400" />
          <h2 className="font-semibold text-[hsl(var(--foreground))]">Notifications</h2>
        </div>
        <div className="space-y-3">
          {(Object.entries(notifications) as [keyof typeof notifications, boolean][]).map(([key, val]) => {
            const labels: Record<string, { title: string; desc: string }> = {
              linkExpiry: { title: 'Link expiry alerts', desc: 'Get notified before links expire' },
              clickMilestones: { title: 'Click milestones', desc: 'Celebrate when links hit click goals' },
              securityAlerts: { title: 'Security alerts', desc: 'Rate limits, blocked IPs, suspicious activity' },
              weeklyReport: { title: 'Weekly digest', desc: 'Summary of your link performance' },
            }
            return (
              <div key={key} className="flex items-center justify-between py-2">
                <div>
                  <p className="text-sm font-medium text-[hsl(var(--foreground))]">{labels[key].title}</p>
                  <p className="text-xs text-[hsl(var(--muted-foreground))]">{labels[key].desc}</p>
                </div>
                <button
                  onClick={() => setNotifications((prev) => ({ ...prev, [key]: !prev[key] }))}
                  className={cn(
                    'relative w-10 h-5 rounded-full transition-colors duration-200',
                    val ? 'bg-brand-600' : 'bg-[hsl(var(--muted))]'
                  )}
                >
                  <div
                    className={cn(
                      'absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform duration-200 shadow-sm',
                      val ? 'translate-x-5' : 'translate-x-0.5'
                    )}
                  />
                </button>
              </div>
            )
          })}
        </div>
      </section>

      {/* Save button */}
      <button onClick={handleSave} className="btn-primary w-full justify-center h-10">
        {saved ? (
          <>✓ Changes Saved</>
        ) : (
          <>
            <Save className="w-4 h-4" />
            Save Changes
          </>
        )}
      </button>
    </div>
  )
}
