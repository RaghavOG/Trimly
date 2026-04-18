'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Sidebar } from '@/components/layout/Sidebar'
import { Navbar } from '@/components/layout/Navbar'
import { me, setToken } from '@/lib/api'
import { MotionPage } from '@/components/ui/MotionPage'

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const router = useRouter()
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let mounted = true
    me()
      .then(() => {
        if (mounted) setLoading(false)
      })
      .catch(() => {
        setToken('')
        router.replace('/login')
      })
    return () => {
      mounted = false
    }
  }, [router])

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[hsl(var(--background))] text-[hsl(var(--muted-foreground))]">
        Checking session...
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[hsl(var(--bg))]">
      <Sidebar />
      <div className="min-h-screen flex flex-col pl-60 max-md:pl-0">
        <Navbar />
        <main className="flex-1 p-6">
          <MotionPage>{children}</MotionPage>
        </main>
      </div>
    </div>
  )
}
