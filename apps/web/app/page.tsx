'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  BarChart3,
  Ban,
  Gauge,
  Globe2,
  Link2,
  Server,
  Smartphone,
  Sparkles,
  Tag,
  Zap,
  ShieldCheck,
  Layers,
} from 'lucide-react';
import { useTheme } from '@/components/providers/ThemeProvider';
import { MotionPage } from '@/components/ui/MotionPage';
import { clearSession, getToken, me } from '@/lib/api';

const stats = [
  { value: '3.5T', label: 'unique 7-character codes', note: '62^7, never reused' },
  { value: '0', label: 'code collisions', note: 'in 5M-code tests at every range' },
  { value: '3.7k/s', label: 'redirects sustained', note: 'peak 8k/s on a single laptop' },
  { value: '21 ms', label: 'p95 redirect latency', note: 'at a steady 1,000 req/s' },
  { value: '0', label: 'errors under load', note: '503,456 requests in the stress run' },
  { value: '1B+', label: 'clicks per month', note: 'about 385/s average, with headroom' },
];

const features = [
  {
    icon: Zap,
    title: 'Instant redirects',
    desc: 'In-memory, Redis, then Postgres. Most clicks never touch the database.',
  },
  {
    icon: BarChart3,
    title: 'Click analytics',
    desc: 'Batched through Kafka and aggregated daily, without slowing a single redirect.',
  },
  {
    icon: Tag,
    title: 'Custom aliases and expiry',
    desc: 'Pick your own code, set an expiry date, switch a link off at any time.',
  },
  {
    icon: Smartphone,
    title: 'App deep links',
    desc: 'Shorten myapp:// and other app links, not just web pages.',
  },
  {
    icon: Ban,
    title: 'Blocklist and regions',
    desc: 'Block a domain or URL worldwide, or only in chosen countries.',
  },
  {
    icon: ShieldCheck,
    title: 'Admin control panel',
    desc: 'Manage links and users, review the audit log and watch service health.',
  },
];

const layers = [
  { icon: Layers, name: 'In-process cache', detail: '5 s, per worker', hit: 'sub-millisecond' },
  { icon: Server, name: 'Redis', detail: 'shared across all workers', hit: 'about 1 ms' },
  { icon: Gauge, name: 'Postgres', detail: 'source of truth', hit: 'only on a cache miss' },
];

const scale = [
  {
    stage: 'Today',
    load: 'up to ~1B clicks / month',
    stack: 'nginx, Node workers, Redis, Postgres, Kafka',
  },
  {
    stage: 'Next',
    load: '~10B / month',
    stack: 'Postgres replica and PgBouncer, more redirect pods, Redis cluster',
  },
  {
    stage: 'Large',
    load: '~100B / month',
    stack: 'CDN and edge redirects, ScyllaDB or DynamoDB for mappings, ClickHouse for analytics',
  },
  {
    stage: 'Trillion',
    load: '~1T / month',
    stack: 'Edge workers serve most clicks, regional clusters, Flink and S3 for the event stream',
  },
];

const steps = [
  {
    icon: Link2,
    title: 'Paste your URL',
    desc: 'The next counter number is scrambled into a unique 7-character code. No database check.',
  },
  {
    icon: Tag,
    title: 'Customize it',
    desc: 'Set an alias, an expiry date, or point it at an app deep link.',
  },
  {
    icon: BarChart3,
    title: 'Share and track',
    desc: 'Every click is recorded in batches and shows up in your analytics.',
  },
];

export default function HomePage() {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [authChecked, setAuthChecked] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setAuthChecked(true);
      setIsLoggedIn(false);
      return;
    }

    me()
      .then(() => setIsLoggedIn(true))
      .catch(() => {
        clearSession();
        setIsLoggedIn(false);
      })
      .finally(() => setAuthChecked(true));
  }, []);

  function handleLogout() {
    clearSession();
    setIsLoggedIn(false);
    router.push('/');
  }

  return (
    <MotionPage>
      <div className="relative min-h-screen overflow-x-hidden">
        <header className="glass-panel sticky top-0 z-50 !rounded-none border-x-0 border-t-0 border-b border-[hsl(var(--border))] px-6 py-3">
          <div className="mx-auto flex max-w-7xl items-center justify-between">
            <Link href="/" className="flex items-center gap-2 text-lg font-semibold">
              <Sparkles className="h-5 w-5 text-brand-600" />
              <span className="text-[hsl(var(--foreground))]">Trimly</span>
            </Link>
            <nav className="hidden gap-6 text-sm text-[hsl(var(--muted-foreground))] md:flex">
              <a className="hover:text-[hsl(var(--foreground))]" href="#features">
                Features
              </a>
              <a className="hover:text-[hsl(var(--foreground))]" href="#numbers">
                Numbers
              </a>
              <a className="hover:text-[hsl(var(--foreground))]" href="#scale">
                Scale
              </a>
              <a className="hover:text-[hsl(var(--foreground))]" href="#how">
                How it works
              </a>
            </nav>
            <div className="flex items-center gap-2">
              <button className="btn-ghost" onClick={toggleTheme}>
                {theme === 'dark' ? 'Light' : 'Dark'}
              </button>
              {authChecked &&
                (isLoggedIn ? (
                  <>
                    <Link href="/dashboard" className="btn-ghost">
                      Dashboard
                    </Link>
                    <button onClick={handleLogout} className="btn-secondary">
                      Logout
                    </button>
                  </>
                ) : (
                  <>
                    <Link href="/login" className="btn-ghost">
                      Sign In
                    </Link>
                    <Link href="/signup" className="btn-primary">
                      Get Started
                    </Link>
                  </>
                ))}
            </div>
          </div>
        </header>

        <section className="mx-auto max-w-7xl px-6 py-20 text-center">
          <div className="mx-auto mb-6 inline-flex rounded-full border border-[hsl(var(--border))] bg-[hsl(var(--muted))] px-4 py-1 text-sm text-[hsl(var(--muted-foreground))]">
            ✦ Built for billions of links
          </div>
          <h1 className="text-5xl leading-tight text-[hsl(var(--foreground))] md:text-7xl">
            Shorten. Share.
            <span className="block text-brand-600">Track Everything.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-[hsl(var(--muted-foreground))]">
            A URL shortener designed for scale: collision-free codes without a database lookup,
            layered caching for fast redirects, and analytics that never slow a click.
          </p>
          <div className="mt-8 flex justify-center gap-3">
            <Link href="/signup" className="btn-primary">
              Start for free <ArrowRight className="h-4 w-4" />
            </Link>
            <a href="#numbers" className="btn-secondary">
              See the numbers
            </a>
          </div>
        </section>

        <section id="numbers" className="mx-auto max-w-7xl px-6 py-10">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
            {stats.map((st, i) => (
              <motion.div
                key={st.label}
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.06 }}
                className="card-premium text-center"
              >
                <div className="text-4xl font-semibold tabular-nums text-brand-600 md:text-5xl">
                  {st.value}
                </div>
                <div className="mt-2 font-medium text-[hsl(var(--foreground))]">{st.label}</div>
                <div className="mt-1 text-xs text-[hsl(var(--muted-foreground))]">{st.note}</div>
              </motion.div>
            ))}
          </div>
          <p className="mt-4 text-center text-xs text-[hsl(var(--muted-foreground))]">
            Measured on one 16-core laptop running the entire stack plus the load generator. Treat
            these as a floor, not a ceiling.
          </p>
        </section>

        <section id="how" className="mx-auto max-w-7xl px-6 py-14">
          <h2 className="mb-8 text-center text-3xl text-[hsl(var(--foreground))]">
            Simple as 1, 2, 3
          </h2>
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
          <h2 className="mb-8 text-center text-3xl text-[hsl(var(--foreground))]">
            Everything you need to run links at scale
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <div key={f.title} className="card-premium">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[hsl(var(--muted))]">
                  <f.icon className="h-4 w-4 text-brand-600" />
                </div>
                <h3 className="font-semibold text-[hsl(var(--foreground))]">{f.title}</h3>
                <p className="mt-1 text-sm text-[hsl(var(--muted-foreground))]">{f.desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-6 py-14">
          <h2 className="mb-2 text-center text-3xl text-[hsl(var(--foreground))]">
            How a click stays fast
          </h2>
          <p className="mx-auto mb-8 max-w-2xl text-center text-sm text-[hsl(var(--muted-foreground))]">
            Each lookup stops at the first layer that has the answer. Unknown codes are remembered
            for 30 seconds, and simultaneous misses share one lookup, so scanners and traffic spikes
            cannot overload the database.
          </p>
          <div className="grid items-stretch gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr]">
            {layers.map((l, i) => (
              <div key={l.name} className="contents">
                <div className="card-premium">
                  <l.icon className="mb-3 h-5 w-5 text-brand-600" />
                  <h3 className="font-semibold text-[hsl(var(--foreground))]">{l.name}</h3>
                  <p className="text-sm text-[hsl(var(--muted-foreground))]">{l.detail}</p>
                  <p className="mt-2 text-xs font-medium text-brand-600">{l.hit}</p>
                </div>
                {i < layers.length - 1 ? (
                  <div className="hidden items-center justify-center md:flex">
                    <ArrowRight className="h-5 w-5 text-[hsl(var(--muted-foreground))]" />
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </section>

        <section id="scale" className="mx-auto max-w-7xl px-6 py-14">
          <h2 className="mb-2 text-center text-3xl text-[hsl(var(--foreground))]">
            Scales from one server to the edge
          </h2>
          <p className="mx-auto mb-8 max-w-2xl text-center text-sm text-[hsl(var(--muted-foreground))]">
            The design stays the same at every stage. You add layers, you do not rewrite.
          </p>
          <div className="grid gap-4 md:grid-cols-4">
            {scale.map((st, i) => (
              <div
                key={st.stage}
                className={`card-premium ${i === 0 ? 'ring-2 ring-brand-500/50' : ''}`}
              >
                <div className="flex items-center gap-2 text-sm font-medium text-brand-600">
                  <Globe2 className="h-4 w-4" /> {st.stage}
                </div>
                <div className="mt-2 text-lg font-semibold text-[hsl(var(--foreground))]">
                  {st.load}
                </div>
                <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">{st.stack}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-4xl px-6 py-16 text-center">
          <h2 className="text-3xl text-[hsl(var(--foreground))]">
            Ready to shorten your first link?
          </h2>
          <div className="mt-6 flex justify-center gap-3">
            <Link href="/signup" className="btn-primary">
              Create an account <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href="/login" className="btn-secondary">
              Sign in
            </Link>
          </div>
        </section>
      </div>
    </MotionPage>
  );
}
