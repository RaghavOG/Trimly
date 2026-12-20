'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Activity,
  Ban,
  BarChart3,
  HeartPulse,
  Link as LinkIcon,
  LogOut,
  Shield,
  Users,
} from 'lucide-react';
import { adminMe, clearSession, getToken } from '@/lib/api';
import {
  ActivityPanel,
  BlocklistPanel,
  LinksPanel,
  OverviewPanel,
  SystemPanel,
  UsersPanel,
} from '@/components/panels';
import { muted } from '@/components/ui';

const TABS = [
  { id: 'overview', label: 'Overview', icon: BarChart3 },
  { id: 'links', label: 'Links', icon: LinkIcon },
  { id: 'users', label: 'Users', icon: Users },
  { id: 'blocklist', label: 'Blocklist', icon: Ban },
  { id: 'activity', label: 'Activity', icon: Activity },
  { id: 'system', label: 'System', icon: HeartPulse },
] as const;
type TabId = (typeof TABS)[number]['id'];

export default function AdminDashboardPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [tab, setTab] = useState<TabId>('overview');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const saved = window.localStorage.getItem('trimly_admin_tab') as TabId | null;
    if (saved && TABS.some((t) => t.id === saved)) setTab(saved);
    if (!getToken()) {
      router.replace('/admin/login');
      return;
    }
    adminMe()
      .then((me) => setEmail(me.user.email))
      .catch(() => {
        clearSession();
        router.replace('/admin/login');
      });
  }, [router]);

  function select(t: TabId) {
    setTab(t);
    window.localStorage.setItem('trimly_admin_tab', t);
  }
  function logout() {
    clearSession();
    router.replace('/admin/login');
  }

  return (
    <main className="min-h-screen p-4 md:p-6">
      <div className="mx-auto max-w-6xl space-y-5">
        <header className="card flex items-center justify-between rounded-xl p-4">
          <div className="flex items-center gap-3">
            <Shield className="h-5 w-5 text-brand-600" />
            <div>
              <div className="font-semibold">Trimly Admin</div>
              <div className={`text-xs ${muted}`}>{email || 'Checking session…'}</div>
            </div>
          </div>
          <button className="btn-secondary" onClick={logout}>
            <LogOut className="h-4 w-4" />
            Logout
          </button>
        </header>

        <nav className="flex gap-1 overflow-x-auto border-b border-[hsl(var(--border))]">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => select(id)}
              className={`flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
                tab === id
                  ? 'border-[hsl(var(--brand))] text-[hsl(var(--foreground))]'
                  : `border-transparent ${muted} hover:text-[hsl(var(--foreground))]`
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </nav>

        {email && tab === 'overview' && <OverviewPanel key={refreshKey} />}
        {email && tab === 'links' && <LinksPanel onChanged={() => setRefreshKey((k) => k + 1)} />}
        {email && tab === 'users' && <UsersPanel me={email} />}
        {email && tab === 'blocklist' && <BlocklistPanel />}
        {email && tab === 'activity' && <ActivityPanel />}
        {email && tab === 'system' && <SystemPanel />}
      </div>
    </main>
  );
}
