'use client'

import { FormEvent, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { signup, setToken } from '@/lib/api'
import { MotionPage } from '@/components/ui/MotionPage'
import { GlowButton } from '@/components/ui/GlowButton'

export default function SignupPage() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      const data = await signup(email.trim(), password)
      setToken(data.accessToken)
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
          <form onSubmit={onSubmit} className="card-premium w-full max-w-md space-y-4 p-6">
            <h1 className="text-2xl font-bold">Create your Trimly account</h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">Start for free. Upgrade when you are ready.</p>
            <input className="input-premium" type="email" placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <input className="input-premium" type="password" placeholder="At least 8 characters" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
            {error && <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-400">{error}</div>}
            <GlowButton type="submit" className="w-full">{loading ? 'Creating account...' : 'Get Started Free'}</GlowButton>
            <p className="text-center text-sm text-zinc-500 dark:text-zinc-400">Already have an account? <Link href="/login" className="text-violet-500">Sign in</Link></p>
          </form>
        </section>
        <section className="hidden bg-[#0A0A0F] p-10 text-zinc-100 lg:flex lg:items-end">
          <div>
            <h2 className="text-4xl font-bold">The modern URL platform for high-performing teams.</h2>
            <p className="mt-3 max-w-md text-zinc-400">Branded links, deep analytics, and delightful workflows out of the box.</p>
          </div>
        </section>
      </main>
    </MotionPage>
  )
}
