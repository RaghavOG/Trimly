'use client'

import { FormEvent, Suspense, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { resetPassword } from '@/lib/api'
import { MotionPage } from '@/components/ui/MotionPage'
import { ArrowLeft, Sparkles } from 'lucide-react'

function ResetPasswordForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const token = searchParams.get('token') ?? ''
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (password !== confirm) {
      setError('Passwords do not match')
      return
    }
    if (password.length < 8) {
      setError('Use at least 8 characters')
      return
    }
    if (!token) {
      setError('Invalid or missing reset link. Request a new one from Forgot password.')
      return
    }
    setLoading(true)
    try {
      await resetPassword(token, password)
      router.replace('/login?reset=1')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="card w-full max-w-md space-y-4 p-6">
      <div className="flex items-center gap-2 text-lg font-semibold">
        <Sparkles className="h-5 w-5 text-brand-600" />
        <span className="text-[hsl(var(--foreground))]">Trimly</span>
      </div>
      <h1 className="text-2xl font-bold text-[hsl(var(--foreground))]">Choose a new password</h1>
      <p className="text-sm text-[hsl(var(--muted-foreground))]">
        Enter a new password for your account. This will sign out other sessions.
      </p>
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label htmlFor="password" className="label">
            New password
          </label>
          <input
            id="password"
            className="input"
            type="password"
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="new-password"
          />
        </div>
        <div>
          <label htmlFor="confirm" className="label">
            Confirm password
          </label>
          <input
            id="confirm"
            className="input"
            type="password"
            minLength={8}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
            autoComplete="new-password"
          />
        </div>
        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-400">
            {error}
          </div>
        )}
        <button type="submit" className="btn-primary w-full justify-center" disabled={loading || !token}>
          {loading ? 'Updating…' : 'Update password'}
        </button>
      </form>
      <Link
        href="/login"
        className="inline-flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to sign in
      </Link>
    </div>
  )
}

export default function ResetPasswordPage() {
  return (
    <MotionPage>
      <main className="flex min-h-screen items-center justify-center px-6 py-10">
        <Suspense
          fallback={
            <div className="text-sm text-[hsl(var(--muted-foreground))]">Loading reset form…</div>
          }
        >
          <ResetPasswordForm />
        </Suspense>
      </main>
    </MotionPage>
  )
}
