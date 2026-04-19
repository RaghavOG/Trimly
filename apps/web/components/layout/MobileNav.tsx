'use client'

import { useEffect } from 'react'
import { DashboardNavPanel } from '@/components/layout/DashboardNavPanel'

type MobileNavProps = {
  open: boolean
  onClose: () => void
}

export function MobileNav({ open, onClose }: MobileNavProps) {
  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <>
      <button
        type="button"
        className="fixed inset-0 z-40 bg-black/50 md:hidden"
        aria-label="Close menu"
        onClick={onClose}
      />
      <aside
        className="fixed inset-y-0 left-0 z-50 flex h-full w-[85vw] max-w-[280px] min-h-0 flex-col border-r border-[hsl(var(--sidebar-border))] bg-[hsl(var(--card))] shadow-xl md:hidden animate-in slide-in-from-left duration-200"
        role="dialog"
        aria-modal="true"
        aria-label="Navigation"
      >
        <DashboardNavPanel onNavigate={onClose} onClose={onClose} />
      </aside>
    </>
  )
}
