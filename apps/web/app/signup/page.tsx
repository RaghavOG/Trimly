'use client'

import { FormEvent, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { getPublicCloudinarySignature, setRefreshToken, setToken, signup } from '@/lib/api'
import { MotionPage } from '@/components/ui/MotionPage'
import { ArrowRight, Sparkles, User } from 'lucide-react'

async function uploadAvatarToCloudinary(file: File): Promise<string> {
  const sig = await getPublicCloudinarySignature()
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

export default function SignupPage() {
  const router = useRouter()
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      let avatarUrl: string | null = null
      if (avatarFile) {
        avatarUrl = await uploadAvatarToCloudinary(avatarFile)
      }
      const data = await signup({
        email: email.trim(),
        password,
        displayName: displayName.trim(),
        avatarUrl,
      })
      setToken(data.accessToken)
      setRefreshToken(data.refreshToken)
      router.replace('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Signup failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <MotionPage>
      <main className="grid min-h-screen lg:grid-cols-2">
        <section className="flex items-center justify-center px-6 py-10">
          <form onSubmit={onSubmit} className="card w-full max-w-md space-y-4 p-6">
            <div className="flex items-center gap-2 text-lg font-semibold">
              <Sparkles className="h-5 w-5 text-brand-600" />
              <span className="text-[hsl(var(--foreground))]">Trimly</span>
            </div>
            <h1 className="text-2xl font-bold text-[hsl(var(--foreground))]">Create your Trimly account</h1>
            <p className="text-sm text-[hsl(var(--muted-foreground))]">
              Add your name and optional photo. You can change these later in Profile.
            </p>
            <div>
              <label htmlFor="displayName" className="label">
                Display name
              </label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[hsl(var(--muted-foreground))]" />
                <input
                  id="displayName"
                  className="input pl-10"
                  type="text"
                  placeholder="Alex Kim"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                  maxLength={120}
                  autoComplete="name"
                />
              </div>
            </div>
            <div>
              <label htmlFor="email" className="label">
                Email Address
              </label>
              <input
                id="email"
                className="input"
                type="email"
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="password" className="label">
                Password
              </label>
              <input
                id="password"
                className="input"
                type="password"
                placeholder="At least 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
              />
            </div>
            <div>
              <label htmlFor="avatar" className="label">
                Profile photo (optional)
              </label>
              <input
                id="avatar"
                className="input cursor-pointer py-2 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-[hsl(var(--muted))] file:px-3 file:py-1.5"
                type="file"
                accept="image/*"
                onChange={(e) => setAvatarFile(e.target.files?.[0] ?? null)}
              />
              <p className="mt-1 text-xs text-[hsl(var(--muted-foreground))]">
                Uses Cloudinary when configured on the API. Leave empty to skip.
              </p>
            </div>
            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-400">
                {error}
              </div>
            )}
            <button type="submit" className="btn-primary w-full justify-center">
              {loading ? 'Creating account...' : 'Get Started Free'}
              {!loading && <ArrowRight className="h-4 w-4" />}
            </button>
            <p className="text-center text-sm text-[hsl(var(--muted-foreground))]">
              Already have an account?{' '}
              <Link href="/login" className="text-brand-600 hover:text-brand-700">
                Sign in
              </Link>
            </p>
          </form>
        </section>
        <section className="hidden border-l border-[hsl(var(--border))] bg-[hsl(var(--card))] p-10 lg:flex lg:items-end">
          <div>
            <h2 className="text-4xl font-bold text-[hsl(var(--foreground))]">
              The modern URL platform for high-performing teams.
            </h2>
            <p className="mt-3 max-w-md text-[hsl(var(--muted-foreground))]">
              Branded links, deep analytics, and delightful workflows out of the box.
            </p>
          </div>
        </section>
      </main>
    </MotionPage>
  )
}
