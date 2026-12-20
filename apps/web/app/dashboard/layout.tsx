'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Sidebar } from '@/components/layout/Sidebar';
import { Navbar } from '@/components/layout/Navbar';
import { MobileNav } from '@/components/layout/MobileNav';
import { ApiError, clearSession, me } from '@/lib/api';
import { MotionPage } from '@/components/ui/MotionPage';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    let mounted = true;
    me()
      .then(() => {
        if (mounted) setLoading(false);
      })
      .catch((err: unknown) => {
        if (!mounted) return;
        // Only treat missing/invalid credentials as logout; network/API blips keep the session.
        if (err instanceof ApiError && err.status === 401) {
          clearSession();
          router.replace('/login');
          return;
        }
        setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [router]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[hsl(var(--background))] text-[hsl(var(--muted-foreground))]">
        Checking session...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[hsl(var(--bg))]">
      <Sidebar />
      <MobileNav open={mobileNavOpen} onClose={() => setMobileNavOpen(false)} />
      <div className="flex min-h-screen flex-col md:pl-60">
        <Navbar onOpenMobileMenu={() => setMobileNavOpen(true)} />
        <main className="flex-1 p-4 md:p-6">
          <MotionPage>{children}</MotionPage>
        </main>
      </div>
    </div>
  );
}
