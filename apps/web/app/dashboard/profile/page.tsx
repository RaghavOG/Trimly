'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import { User, Mail, Calendar, Save, ShieldCheck } from 'lucide-react'
import { getCloudinarySignature, me, updateProfile } from '@/lib/api'

async function uploadAvatarToCloudinary(file: File): Promise<string> {
  const sig = await getCloudinarySignature()
  const fd = new FormData()
  fd.append('file', file)
  fd.append('api_key', sig.apiKey)
  fd.append('timestamp', String(sig.timestamp))
  fd.append('signature', sig.signature)
  fd.append('folder', sig.folder)
  const url = `https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`
  const resp = await fetch(url, { method: 'POST', body: fd })
  const data = (await resp.json()) as { secure_url?: string; error?: { message?: string } }
  if (!resp.ok || !data.secure_url) {
    throw new Error(data.error?.message ?? 'Image upload failed')
  }
  return data.secure_url
}

export default function ProfilePage() {
  const [loading, setLoading] = useState(true)
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [form, setForm] = useState({
    displayName: '',
    email: '',
    avatarUrl: '' as string | null,
    timezone: 'Asia/Kolkata',
    bio: 'Building smarter short links and better campaigns.',
  })
  const [avatarFile, setAvatarFile] = useState<File | null>(null)

  useEffect(() => {
    let mounted = true
    me()
      .then((res) => {
        if (!mounted) return
        setForm((prev) => ({
          ...prev,
          email: res.user.email,
          displayName: res.user.displayName || res.user.email.split('@')[0] || prev.displayName,
          avatarUrl: res.user.avatarUrl,
        }))
      })
      .finally(() => {
        if (mounted) setLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [])

  async function onSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      let avatarUrl = form.avatarUrl
      if (avatarFile) {
        avatarUrl = await uploadAvatarToCloudinary(avatarFile)
      }
      const res = await updateProfile({
        displayName: form.displayName.trim(),
        avatarUrl: avatarUrl ?? null,
      })
      if (res.user) {
        setForm((prev) => ({
          ...prev,
          displayName: res.user!.displayName,
          avatarUrl: res.user!.avatarUrl,
        }))
      }
      setSaved(true)
      setAvatarFile(null)
      setTimeout(() => setSaved(false), 1800)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const initials = form.displayName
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
          {form.avatarUrl ? (
            <Image
              src={form.avatarUrl}
              alt=""
              width={64}
              height={64}
              className="h-16 w-16 rounded-full object-cover border border-[hsl(var(--border))]"
            />
          ) : (
            <div className="w-16 h-16 rounded-full bg-[hsl(var(--brand))] text-white flex items-center justify-center text-xl font-semibold">
              {initials}
            </div>
          )}
          <div>
            <p className="text-lg font-semibold text-[hsl(var(--foreground))]">{form.displayName || 'Member'}</p>
            <p className="text-sm text-[hsl(var(--muted-foreground))]">{form.email}</p>
            <span className="inline-flex items-center gap-1 mt-1 text-xs px-2 py-1 rounded-full bg-emerald-500/10 text-emerald-500">
              <ShieldCheck className="w-3 h-3" />
              Account active
            </span>
          </div>
        </div>
      </section>

      <form onSubmit={onSave} className="card p-6 space-y-5">
        {error && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-400">
            {error}
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="displayName" className="label">
              Display name
            </label>
            <div className="relative">
              <User className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[hsl(var(--muted-foreground))]" />
              <input
                id="displayName"
                type="text"
                className="input pl-10"
                value={form.displayName}
                onChange={(e) => setForm((prev) => ({ ...prev, displayName: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <label htmlFor="email" className="label">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[hsl(var(--muted-foreground))]" />
              <input
                id="email"
                type="email"
                className="input pl-10"
                value={form.email}
                disabled
              />
            </div>
          </div>
        </div>

        <div>
          <label htmlFor="avatar" className="label">
            New profile photo
          </label>
          <input
            id="avatar"
            type="file"
            accept="image/*"
            className="input cursor-pointer py-2 text-sm"
            onChange={(e) => setAvatarFile(e.target.files?.[0] ?? null)}
          />
          <p className="mt-1 text-xs text-[hsl(var(--muted-foreground))]">
            Uses Cloudinary when the API is configured. Saves display name without a new photo.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="timezone" className="label">
              Timezone
            </label>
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
            <label htmlFor="joined" className="label">
              Joined
            </label>
            <div className="relative">
              <Calendar className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[hsl(var(--muted-foreground))]" />
              <input id="joined" className="input pl-10" value="Apr 2026" disabled />
            </div>
          </div>
        </div>

        <div>
          <label htmlFor="bio" className="label">
            Bio
          </label>
          <textarea
            id="bio"
            rows={4}
            className="input min-h-[110px]"
            value={form.bio}
            onChange={(e) => setForm((prev) => ({ ...prev, bio: e.target.value }))}
          />
        </div>

        <button type="submit" className="btn-primary w-full justify-center" disabled={saving}>
          <Save className="w-4 h-4" />
          {loading ? 'Loading profile...' : saving ? 'Saving...' : saved ? 'Saved' : 'Save Profile'}
        </button>
      </form>
    </div>
  )
}
