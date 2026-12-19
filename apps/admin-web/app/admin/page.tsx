'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Activity, LogOut, Shield, Users, Link as LinkIcon } from 'lucide-react';
import { adminHealth, adminMe, adminOverview, clearSession } from '@/lib/api';

type Overview = {
  users: number;
  totalLinks: number;
  activeLinks: number;
};

export default function AdminDashboardPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [overview, setOverview] = useState<Overview>({ users: 0, totalLinks: 0, activeLinks: 0 });
  const [ready, setReady] = useState<'checking' | 'ok' | 'fail'>('checking');

  useEffect(() => {
    let mounted = true;
    Promise.all([
      adminMe(),
      adminOverview(),
      // A failing health probe must never log the admin out.
      adminHealth().catch(() => ({ status: 'fail', checks: {} })),
    ])
      .then(([me, ov, health]) => {
        if (!mounted) return;
        setEmail(me.user.email);
        setOverview(ov);
        setReady(health.status === 'ok' ? 'ok' : 'fail');
      })
      .catch(() => {
        clearSession();
        router.replace('/admin/login');
      });
    return () => {
      mounted = false;
    };
  }, [router]);

  function logout() {
    clearSession();
    router.replace('/admin/login');
  }

  return (
    <main className="min-h-screen p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="card p-5 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 text-lg font-semibold">
              <Shield className="h-5 w-5 text-brand-600" />
              <span>Trimly Admin</span>
            </div>
            <p className="text-sm text-[hsl(var(--muted-foreground))] mt-1">
              {email || 'Checking admin session...'}
            </p>
          </div>
          <button className="btn-secondary" onClick={logout}>
            <LogOut className="h-4 w-4" />
            Logout
          </button>
        </header>

        <section className="grid gap-4 md:grid-cols-3">
          <div className="card p-5">
            <p className="text-sm text-[hsl(var(--muted-foreground))]">Users</p>
            <p className="mt-2 text-3xl font-semibold">{overview.users}</p>
            <Users className="mt-3 h-4 w-4 text-brand-600" />
          </div>
          <div className="card p-5">
            <p className="text-sm text-[hsl(var(--muted-foreground))]">Total Links</p>
            <p className="mt-2 text-3xl font-semibold">{overview.totalLinks}</p>
            <LinkIcon className="mt-3 h-4 w-4 text-brand-600" />
          </div>
          <div className="card p-5">
            <p className="text-sm text-[hsl(var(--muted-foreground))]">Active Links</p>
            <p className="mt-2 text-3xl font-semibold">{overview.activeLinks}</p>
            <Activity className="mt-3 h-4 w-4 text-brand-600" />
          </div>
        </section>

        <section className="card p-5">
          <h2 className="text-lg font-semibold">Readiness</h2>
          <p className="mt-2 text-sm">
            Status:{' '}
            <span
              className={
                ready === 'ok'
                  ? 'text-emerald-500'
                  : ready === 'fail'
                    ? 'text-red-400'
                    : 'text-amber-500'
              }
            >
              {ready}
            </span>
          </p>
          <p className="mt-2 text-xs text-[hsl(var(--muted-foreground))]">
            This app expects API-side admin enforcement via `ADMIN_EMAILS` / `TRIMLY_ADMIN_EMAILS`.
          </p>
        </section>
      </div>
    </main>
  );
}
