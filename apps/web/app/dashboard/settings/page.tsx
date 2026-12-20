'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, Palette, Save, Moon, Sun, Lock } from 'lucide-react';
import { useTheme } from '@/components/providers/ThemeProvider';
import { cn } from '@/lib/utils';
import { changePassword, clearSession, me } from '@/lib/api';

export default function SettingsPage() {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [saved, setSaved] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwLoading, setPwLoading] = useState(false);
  useEffect(() => {
    me().catch(() => {});
  }, []);

  const [notifications, setNotifications] = useState({
    linkExpiry: true,
    clickMilestones: true,
    securityAlerts: true,
    weeklyReport: false,
  });

  async function handleSave() {
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setPwError('');
    if (newPassword.length < 8) {
      setPwError('New password must be at least 8 characters');
      return;
    }
    setPwLoading(true);
    try {
      await changePassword(currentPassword, newPassword);
      clearSession();
      router.replace('/login?passwordChanged=1');
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Could not change password');
    } finally {
      setPwLoading(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6 animate-in">
      <div>
        <h1 className="text-2xl font-bold text-[hsl(var(--foreground))]">Settings</h1>
        <p className="text-sm text-[hsl(var(--muted-foreground))] mt-1">
          Manage app preferences and notification behavior.
        </p>
      </div>

      {/* Appearance */}
      <section className="card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-brand-400" />
          <h2 className="font-semibold text-[hsl(var(--foreground))]">Appearance</h2>
        </div>
        <p className="text-sm text-[hsl(var(--muted-foreground))]">Customize how Trimly looks.</p>
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => theme === 'light' && toggleTheme()}
            className={cn(
              'p-4 rounded-xl border-2 text-left transition-all duration-150 group',
              theme === 'dark'
                ? 'border-brand-500 bg-brand-500/10'
                : 'border-[hsl(var(--border))] hover:border-[hsl(var(--muted-foreground))]',
            )}
          >
            <div className="w-8 h-8 rounded-lg bg-slate-900 flex items-center justify-center mb-3">
              <Moon className="w-4 h-4 text-brand-400" />
            </div>
            <p className="text-sm font-medium text-[hsl(var(--foreground))]">Dark Mode</p>
            <p className="text-xs text-[hsl(var(--muted-foreground))]">Easy on the eyes</p>
          </button>
          <button
            onClick={() => theme === 'dark' && toggleTheme()}
            className={cn(
              'p-4 rounded-xl border-2 text-left transition-all duration-150',
              theme === 'light'
                ? 'border-brand-500 bg-brand-500/10'
                : 'border-[hsl(var(--border))] hover:border-[hsl(var(--muted-foreground))]',
            )}
          >
            <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center mb-3">
              <Sun className="w-4 h-4 text-amber-500" />
            </div>
            <p className="text-sm font-medium text-[hsl(var(--foreground))]">Light Mode</p>
            <p className="text-xs text-[hsl(var(--muted-foreground))]">Clean and bright</p>
          </button>
        </div>
      </section>

      {/* Security */}
      <section className="card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-brand-400" />
          <h2 className="font-semibold text-[hsl(var(--foreground))]">Security</h2>
        </div>
        <p className="text-sm text-[hsl(var(--muted-foreground))]">
          Change your password. You will be signed out everywhere and need to sign in again.
        </p>
        <form onSubmit={handleChangePassword} className="space-y-3 max-w-md">
          <div>
            <label htmlFor="currentPassword" className="label">
              Current password
            </label>
            <input
              id="currentPassword"
              type="password"
              className="input"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>
          <div>
            <label htmlFor="newPassword" className="label">
              New password
            </label>
            <input
              id="newPassword"
              type="password"
              className="input"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              minLength={8}
              autoComplete="new-password"
              required
            />
          </div>
          {pwError && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-400">
              {pwError}
            </div>
          )}
          <button type="submit" className="btn-secondary justify-center" disabled={pwLoading}>
            {pwLoading ? 'Updating…' : 'Update password'}
          </button>
        </form>
      </section>

      {/* Notifications */}
      <section className="card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-brand-400" />
          <h2 className="font-semibold text-[hsl(var(--foreground))]">Notifications</h2>
        </div>
        <div className="space-y-3">
          {(Object.entries(notifications) as [keyof typeof notifications, boolean][]).map(
            ([key, val]) => {
              const labels: Record<string, { title: string; desc: string }> = {
                linkExpiry: {
                  title: 'Link expiry alerts',
                  desc: 'Get notified before links expire',
                },
                clickMilestones: {
                  title: 'Click milestones',
                  desc: 'Celebrate when links hit click goals',
                },
                securityAlerts: {
                  title: 'Security alerts',
                  desc: 'Rate limits, blocked IPs, suspicious activity',
                },
                weeklyReport: { title: 'Weekly digest', desc: 'Summary of your link performance' },
              };
              return (
                <div key={key} className="flex items-center justify-between py-2">
                  <div>
                    <p className="text-sm font-medium text-[hsl(var(--foreground))]">
                      {labels[key].title}
                    </p>
                    <p className="text-xs text-[hsl(var(--muted-foreground))]">
                      {labels[key].desc}
                    </p>
                  </div>
                  <button
                    onClick={() => setNotifications((prev) => ({ ...prev, [key]: !prev[key] }))}
                    className={cn(
                      'relative w-10 h-5 rounded-full transition-colors duration-200',
                      val ? 'bg-brand-600' : 'bg-[hsl(var(--muted))]',
                    )}
                  >
                    <div
                      className={cn(
                        'absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform duration-200 shadow-sm',
                        val ? 'translate-x-5' : 'translate-x-0.5',
                      )}
                    />
                  </button>
                </div>
              );
            },
          )}
        </div>
      </section>

      {/* Save button */}
      <button onClick={handleSave} className="btn-primary w-full justify-center h-10">
        {saved ? (
          <>✓ Changes Saved</>
        ) : (
          <>
            <Save className="w-4 h-4" />
            Save Changes
          </>
        )}
      </button>
    </div>
  );
}
