'use client'

import { FormEvent, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { login, setRefreshToken, setToken } from '@/lib/api'
import { MotionPage } from '@/components/ui/MotionPage'
import { ArrowRight, Sparkles } from 'lucide-react'

export default function LoginPage() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [banner, setBanner] = useState('')

  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    if (q.get('reset') === '1') {
      setBanner('Password updated. Sign in with your new password.')
      window.history.replaceState({}, '', '/login')
    }
    if (q.get('passwordChanged') === '1') {
      setBanner('Password changed. Sign in again.')
      window.history.replaceState({}, '', '/login')
    }
  }, [])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const data = await login(email.trim(), password)
      setToken(data.accessToken)
      setRefreshToken(data.refreshToken)
      router.replace('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed')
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
            <h1 className="text-2xl font-bold text-[hsl(var(--foreground))]">Welcome back</h1>
            <p className="text-sm text-[hsl(var(--muted-foreground))]">Sign in to manage your links and analytics.</p>

            {banner && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">
                {banner}
              </div>
            )}

            <div>
              <label htmlFor="email" className="label">Email Address</label>
              <input
                id="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                type="email"
                placeholder="you@company.com"
                required
              />
            </div>
            <div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="password" className="label mb-0">Password</label>
                <Link href="/forgot-password" className="text-xs text-brand-600 hover:text-brand-700">
                  Forgot password?
                </Link>
              </div>
              <input
                id="password"
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                type="password"
                minLength={8}
                placeholder="Password"
                required
              />
            </div>
            {error && <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-400">{error}</div>}
            <button type="submit" className="btn-primary w-full justify-center">
              {loading ? 'Signing in...' : 'Sign In'}
              {!loading && <ArrowRight className="h-4 w-4" />}
            </button>
            <p className="text-center text-sm text-[hsl(var(--muted-foreground))]">New to Trimly? <Link href="/signup" className="text-brand-600 hover:text-brand-700">Create account</Link></p>
          </form>
        </section>
        <section className="relative hidden overflow-hidden border-l border-[hsl(var(--border))] bg-[hsl(var(--card))] p-10 lg:flex lg:flex-col lg:justify-between">
          <div className="text-sm text-[hsl(var(--muted-foreground))]">Trusted by 50,000+ marketers</div>
          <div>
            <h2 className="text-4xl font-bold text-[hsl(var(--foreground))]">Shorten smarter. Grow faster.</h2>
            <p className="mt-3 max-w-md text-[hsl(var(--muted-foreground))]">Create branded links, track engagement, and optimize campaigns with real-time insights.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--background))] p-4 text-[hsl(var(--foreground))]">847K clicks tracked</div>
            <div className="rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--background))] p-4 text-[hsl(var(--foreground))]">99.9% uptime</div>
          </div>
        </section>
      </main>
    </MotionPage>
  )
}
