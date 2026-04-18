'use client'

import { FormEvent, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { login, setToken } from '@/lib/api'
import { MotionPage } from '@/components/ui/MotionPage'
import { GlowButton } from '@/components/ui/GlowButton'
import { Sparkles } from 'lucide-react'

export default function LoginPage() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const data = await login(email.trim(), password)
      setToken(data.accessToken)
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
          <form onSubmit={onSubmit} className="card-premium w-full max-w-md space-y-4 p-6">
            <div className="flex items-center gap-2 text-lg font-semibold">
              <Sparkles className="h-5 w-5 text-violet-500" />
              <span className="bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 bg-clip-text text-transparent">Trimly</span>
            </div>
            <h1 className="text-2xl font-bold">Welcome back</h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">Sign in to manage your links and analytics.</p>
            <input className="input-premium" value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="you@company.com" required />
            <input className="input-premium" value={password} onChange={(e) => setPassword(e.target.value)} type="password" minLength={8} placeholder="Password" required />
            {error && <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-400">{error}</div>}
            <GlowButton type="submit" className="w-full">{loading ? 'Signing in...' : 'Sign In'}</GlowButton>
            <p className="text-center text-sm text-zinc-500 dark:text-zinc-400">New to Trimly? <Link href="/signup" className="text-violet-500">Create account</Link></p>
          </form>
        </section>
        <section className="relative hidden overflow-hidden bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 p-10 text-white lg:flex lg:flex-col lg:justify-between">
          <div className="text-sm">Trusted by 50,000+ marketers</div>
          <div>
            <h2 className="text-4xl font-bold">Shorten smarter. Grow faster.</h2>
            <p className="mt-3 max-w-md text-white/85">Create branded links, track engagement, and optimize campaigns with real-time insights.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-white/20 p-4">847K clicks tracked</div>
            <div className="rounded-2xl bg-white/20 p-4">99.9% uptime</div>
          </div>
        </section>
      </main>
    </MotionPage>
  )
}
