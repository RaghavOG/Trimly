'use client'

import { FormEvent, useState } from 'react'
import Link from 'next/link'
import { forgotPassword } from '@/lib/api'
import { MotionPage } from '@/components/ui/MotionPage'
import { ArrowLeft, Sparkles } from 'lucide-react'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await forgotPassword(email.trim())
      setDone(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <MotionPage>
      <main className="flex min-h-screen items-center justify-center px-6 py-10">
        <div className="card w-full max-w-md space-y-4 p-6">
          <div className="flex items-center gap-2 text-lg font-semibold">
            <Sparkles className="h-5 w-5 text-brand-600" />
            <span className="text-[hsl(var(--foreground))]">Trimly</span>
          </div>
          <h1 className="text-2xl font-bold text-[hsl(var(--foreground))]">Reset password</h1>
          <p className="text-sm text-[hsl(var(--muted-foreground))]">
            Enter your email and we will send a reset link if an account exists.
          </p>
          {done ? (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-3 text-sm text-emerald-200">
              If an account exists for that email, check your inbox for the next steps.
            </div>
          ) : (
            <form onSubmit={onSubmit} className="space-y-4">
              <div>
                <label htmlFor="email" className="label">
                  Email
                </label>
                <input
                  id="email"
                  className="input"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                />
              </div>
              {error && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-400">
                  {error}
                </div>
              )}
              <button type="submit" className="btn-primary w-full justify-center" disabled={loading}>
                {loading ? 'Sending…' : 'Send reset link'}
              </button>
            </form>
          )}
          <Link
            href="/login"
            className="inline-flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to sign in
          </Link>
        </div>
      </main>
    </MotionPage>
  )
}
