'use client'

import { useEffect, useState } from 'react'
import { User, Mail, Calendar, Save, ShieldCheck } from 'lucide-react'
import { me } from '@/lib/api'

export default function ProfilePage() {
  const [loading, setLoading] = useState(true)
  const [saved, setSaved] = useState(false)
  const [form, setForm] = useState({
    fullName: 'Trimly User',
    email: 'user@trimly.io',
    timezone: 'Asia/Kolkata',
    bio: 'Building smarter short links and better campaigns.',
  })

  useEffect(() => {
    let mounted = true
    me()
      .then((res) => {
        if (!mounted) return
        setForm((prev) => ({
          ...prev,
          email: res.user.email,
          fullName: res.user.email.split('@')[0] || prev.fullName,
        }))
      })
      .finally(() => {
        if (mounted) setLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [])

  function onSave(e: React.FormEvent) {
    e.preventDefault()
    setSaved(true)
    setTimeout(() => setSaved(false), 1800)
  }

  const initials = form.fullName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((x) => x[0]?.toUpperCase())
    .join('') || 'U'

  return (
    <div className="max-w-3xl mx-auto space-y-6 animate-in">
      <div>
        <h1 className="text-2xl font-bold text-[hsl(var(--foreground))]">Profile</h1>
        <p className="text-sm text-[hsl(var(--muted-foreground))] mt-1">
          Manage your public identity and account details.
        </p>
      </div>

      <section className="card p-6">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-[hsl(var(--brand))] text-white flex items-center justify-center text-xl font-semibold">
            {initials}
          </div>
          <div>
            <p className="text-lg font-semibold text-[hsl(var(--foreground))]">{form.fullName}</p>
            <p className="text-sm text-[hsl(var(--muted-foreground))]">{form.email}</p>
            <span className="inline-flex items-center gap-1 mt-1 text-xs px-2 py-1 rounded-full bg-emerald-500/10 text-emerald-500">
              <ShieldCheck className="w-3 h-3" />
              Verified account
            </span>
          </div>
        </div>
      </section>

      <form onSubmit={onSave} className="card p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="fullName" className="label">Full Name</label>
            <div className="relative">
              <User className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[hsl(var(--muted-foreground))]" />
              <input
                id="fullName"
                type="text"
                className="input pl-10"
                value={form.fullName}
                onChange={(e) => setForm((prev) => ({ ...prev, fullName: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <label htmlFor="email" className="label">Email Address</label>
            <div className="relative">
              <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[hsl(var(--muted-foreground))]" />
              <input
                id="email"
                type="email"
                className="input pl-10"
                value={form.email}
                onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="timezone" className="label">Timezone</label>
            <select
              id="timezone"
              className="input"
              value={form.timezone}
              onChange={(e) => setForm((prev) => ({ ...prev, timezone: e.target.value }))}
            >
              <option value="Asia/Kolkata">Asia/Kolkata</option>
              <option value="UTC">UTC</option>
              <option value="Europe/London">Europe/London</option>
              <option value="America/New_York">America/New_York</option>
            </select>
          </div>
          <div>
            <label htmlFor="joined" className="label">Joined</label>
            <div className="relative">
              <Calendar className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[hsl(var(--muted-foreground))]" />
              <input id="joined" className="input pl-10" value="Apr 2026" disabled />
            </div>
          </div>
        </div>

        <div>
          <label htmlFor="bio" className="label">Bio</label>
          <textarea
            id="bio"
            rows={4}
            className="input min-h-[110px]"
            value={form.bio}
            onChange={(e) => setForm((prev) => ({ ...prev, bio: e.target.value }))}
          />
        </div>

        <button type="submit" className="btn-primary w-full justify-center">
          <Save className="w-4 h-4" />
          {loading ? 'Loading profile...' : saved ? 'Saved' : 'Save Profile'}
        </button>
      </form>
    </div>
  )
}
