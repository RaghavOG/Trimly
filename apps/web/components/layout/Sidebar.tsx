'use client'

import { DashboardNavPanel } from '@/components/layout/DashboardNavPanel'

export function Sidebar() {
  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 min-h-0 flex-col border-r border-[hsl(var(--sidebar-border))] bg-[hsl(var(--card))/0.9] backdrop-blur-xl md:flex">
      <DashboardNavPanel />
    </aside>
  )
}
