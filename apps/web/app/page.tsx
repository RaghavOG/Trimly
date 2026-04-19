'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { ArrowRight, Link2, PlayCircle, Sparkles, Tag, BarChart3, Check } from 'lucide-react'
import { useTheme } from '@/components/providers/ThemeProvider'
import { MotionPage } from '@/components/ui/MotionPage'
import { clearSession, getToken, me } from '@/lib/api'

const steps = [
  { icon: Link2, title: 'Paste your URL', desc: 'Drop any long link in one click.' },
  { icon: Tag, title: 'Customize your link', desc: 'Set aliases, expiry, and campaign tags.' },
  { icon: BarChart3, title: 'Share & track', desc: 'See live clicks, referrers, and trends.' },
]

export default function HomePage() {
  const router = useRouter()
  const { theme, toggleTheme } = useTheme()
  const [authChecked, setAuthChecked] = useState(false)
  const [isLoggedIn, setIsLoggedIn] = useState(false)

  useEffect(() => {
    const token = getToken()
    if (!token) {
      setAuthChecked(true)
      setIsLoggedIn(false)
      return
    }

    me()
      .then(() => setIsLoggedIn(true))
      .catch(() => {
        clearSession()
        setIsLoggedIn(false)
      })
      .finally(() => setAuthChecked(true))
  }, [])

  function handleLogout() {
    clearSession()
    setIsLoggedIn(false)
    router.push('/')
  }

  return (
    <MotionPage>
      <div className="relative min-h-screen overflow-x-hidden">
        <header className="sticky top-0 z-50 border-b border-[hsl(var(--border))] glass-panel px-6 py-3">
          <div className="mx-auto flex max-w-7xl items-center justify-between">
            <Link href="/" className="flex items-center gap-2 text-lg font-semibold">
              <Sparkles className="h-5 w-5 text-brand-600" />
              <span className="text-[hsl(var(--foreground))]">Trimly</span>
            </Link>
            <nav className="hidden gap-6 text-sm text-[hsl(var(--muted-foreground))] md:flex">
              <a className="hover:text-[hsl(var(--foreground))]" href="#features">Features</a>
              <a className="hover:text-[hsl(var(--foreground))]" href="#pricing">Pricing</a>
              <a className="hover:text-[hsl(var(--foreground))]" href="#">Docs</a>
              <a className="hover:text-[hsl(var(--foreground))]" href="#">Blog</a>
            </nav>
            <div className="flex items-center gap-2">
              <button className="btn-ghost" onClick={toggleTheme}>{theme === 'dark' ? 'Light' : 'Dark'}</button>
              {authChecked && (
                isLoggedIn ? (
                  <>
                    <Link href="/dashboard" className="btn-ghost">Dashboard</Link>
                    <button onClick={handleLogout} className="btn-secondary">Logout</button>
                  </>
                ) : (
                  <>
                    <Link href="/login" className="btn-ghost">Sign In</Link>
                    <Link href="/signup" className="btn-primary">Get Started Free</Link>
                  </>
                )
              )}
            </div>
          </div>
        </header>

        <section className="mx-auto flex max-w-7xl flex-col gap-10 px-6 py-20">
          <div className="text-center">
            <div className="mx-auto mb-6 inline-flex rounded-full border border-[hsl(var(--border))] bg-[hsl(var(--muted))] px-4 py-1 text-sm text-[hsl(var(--muted-foreground))]">
              ✦ Trusted by 50,000+ marketers
            </div>
            <h1 className="text-5xl leading-tight text-[hsl(var(--foreground))] md:text-7xl">
              Shorten. Share.
              <span className="block text-brand-600">
                Track Everything.
              </span>
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-[hsl(var(--muted-foreground))]">
              The smartest link management platform for modern teams.
            </p>
            <div className="mt-8 flex justify-center gap-3">
              <Link href="/signup" className="btn-primary">Start for free <ArrowRight className="h-4 w-4" /></Link>
              <button className="btn-secondary"><PlayCircle className="h-4 w-4" /> See how it works</button>
            </div>
          </div>

          <motion.div
            animate={{ y: [0, -8, 0] }}
            transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
            className="card-premium mx-auto w-full max-w-5xl p-2"
          >
            <div className="h-[360px] w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--background))] p-6">
              <div className="mb-3 h-4 w-28 rounded bg-[hsl(var(--muted))]" />
              <div className="grid h-[300px] grid-cols-3 gap-3">
                <div className="rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))]" />
                <div className="col-span-2 rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))]" />
                <div className="col-span-3 rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))]" />
              </div>
            </div>
          </motion.div>
        </section>

        <section className="mx-auto max-w-7xl px-6 py-14">
          <h2 className="mb-8 text-center text-3xl text-[hsl(var(--foreground))]">Simple as 1, 2, 3</h2>
          <div className="grid gap-4 md:grid-cols-3">
            {steps.map((s, i) => (
              <motion.div
                key={s.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.15 }}
                className="card-premium"
              >
                <div className="mb-2 text-4xl font-semibold text-brand-600">{i + 1}</div>
                <s.icon className="mb-3 h-5 w-5 text-brand-600" />
                <h3 className="font-semibold text-[hsl(var(--foreground))]">{s.title}</h3>
                <p className="mt-1 text-sm text-[hsl(var(--muted-foreground))]">{s.desc}</p>
              </motion.div>
            ))}
          </div>
        </section>

        <section id="features" className="mx-auto max-w-7xl px-6 py-14">
          <h2 className="mb-8 text-center text-3xl text-[hsl(var(--foreground))]">Feature-packed for growth teams</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {['Custom Aliases', 'Click Analytics', 'Expiration Dates', 'QR Codes', 'Team Collaboration', 'API Access'].map((f) => (
              <div key={f} className="card-premium">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[hsl(var(--muted))]">
                  <Check className="h-4 w-4 text-brand-600" />
                </div>
                <h3 className="font-semibold text-[hsl(var(--foreground))]">{f}</h3>
                <p className="mt-1 text-sm text-[hsl(var(--muted-foreground))]">Premium controls and delightful UX for every link.</p>
              </div>
            ))}
          </div>
        </section>

        <section id="pricing" className="mx-auto max-w-7xl px-6 py-14">
          <h2 className="mb-8 text-center text-3xl text-[hsl(var(--foreground))]">Pricing built to scale</h2>
          <div className="grid gap-4 md:grid-cols-3">
            {['Free', 'Pro', 'Enterprise'].map((p) => (
              <div key={p} className={`card-premium ${p === 'Pro' ? 'ring-2 ring-brand-500/50' : ''}`}>
                <h3 className="text-lg font-semibold text-[hsl(var(--foreground))]">{p}</h3>
                <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">{p === 'Free' ? 'Get started fast.' : p === 'Pro' ? 'Most popular for teams.' : 'Advanced governance.'}</p>
                <button className="btn-primary mt-6 w-full">Choose {p}</button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </MotionPage>
  )
}
