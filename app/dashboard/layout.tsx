import { Suspense } from 'react'
import { DashboardShell } from '@/components/layout/DashboardShell'

// Every page under /dashboard shares the sidebar, so moving between the
// overview, a project and back never swaps the whole screen.
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#09090b]" />}>
      <DashboardShell>{children}</DashboardShell>
    </Suspense>
  )
}
