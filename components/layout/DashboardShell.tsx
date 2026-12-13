'use client'

import { useEffect, useState, type ComponentType } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { LogOut, Github, BookOpen } from 'lucide-react'
import {
  ScoreIcon, EnsembleIcon, MetronomeIcon, BeatPatternIcon, MusicStandIcon, type OrchestraIconProps,
} from '@/components/icons/orchestra'

export type DashboardView = 'projects' | 'grid' | 'agents' | 'mesh' | 'templates'
export const DASHBOARD_VIEWS: DashboardView[] = ['projects', 'grid', 'agents', 'mesh', 'templates']

export const viewHref = (v: DashboardView) => (v === 'projects' ? '/dashboard' : `/dashboard?view=${v}`)

interface NavItem { id: DashboardView; label: string; icon: ComponentType<OrchestraIconProps>; hint: string }

const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: 'Workspace',
    items: [
      { id: 'projects', label: 'Projects', icon: ScoreIcon, hint: 'All your projects' },
      { id: 'grid', label: 'Live grid', icon: EnsembleIcon, hint: 'Every agent at a glance' },
      { id: 'agents', label: 'Agents', icon: MetronomeIcon, hint: 'Machines and tokens' },
    ],
  },
  {
    title: 'Teams',
    items: [
      { id: 'mesh', label: 'Mesh', icon: BeatPatternIcon, hint: 'Who may ask whom' },
      { id: 'templates', label: 'Templates', icon: MusicStandIcon, hint: 'Create a team in one click' },
    ],
  },
]
const NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items)

/** Which nav item is lit, for any page under /dashboard. */
function useActiveView(): DashboardView {
  const pathname = usePathname()
  const params = useSearchParams()
  if (pathname.startsWith('/dashboard/projects')) return 'projects'
  if (pathname.startsWith('/dashboard/agents') || pathname.startsWith('/dashboard/agent-manager')) return 'agents'
  const v = params.get('view') as DashboardView | null
  return v && DASHBOARD_VIEWS.includes(v) ? v : 'projects'
}

/** Light-weight counts for the sidebar badges; the pages fetch their own data. */
function useCounts() {
  const [counts, setCounts] = useState({ projects: 0, online: 0 })
  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const res = await fetch('/api/projects')
        if (!res.ok) return
        const data = await res.json()
        const list: { agentOnline: boolean }[] = data.projects ?? []
        if (alive) setCounts({ projects: list.length, online: list.filter((p) => p.agentOnline).length })
      } catch { /* offline — keep last counts */ }
    }
    load()
    const t = setInterval(load, 15000)
    return () => { alive = false; clearInterval(t) }
  }, [])
  return counts
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const active = useActiveView()
  const { projects, online } = useCounts()

  // The terminal workspace is full-screen and brings its own chrome.
  if (pathname.startsWith('/dashboard/terminal')) return <>{children}</>

  const signOut = async () => {
    await fetch('/api/auth/sign-out', { method: 'POST' })
    router.push('/login')
  }

  return (
    <div className="min-h-screen bg-[#09090b] md:pl-64">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-50 hidden w-64 flex-col border-r border-zinc-800/60 bg-zinc-950/80 backdrop-blur-xl md:flex">
        <div className="px-5 pb-4 pt-5">
          <Brand />
        </div>

        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-2" aria-label="Main">
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              <p className="mb-1.5 px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-600">{group.title}</p>
              <ul className="space-y-0.5">
                {group.items.map(({ id, label, icon: Icon, hint }) => {
                  const on = active === id
                  return (
                    <li key={id}>
                      <Link
                        href={viewHref(id)}
                        aria-current={on ? 'page' : undefined}
                        title={hint}
                        className={`group relative flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-all duration-200 ${
                          on ? 'bg-green-500/10 text-green-300' : 'text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-100'
                        }`}
                      >
                        {on && <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-green-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" />}
                        <Icon className={`h-[18px] w-[18px] shrink-0 transition-colors ${on ? 'text-green-400' : 'text-zinc-500 group-hover:text-zinc-300'}`} />
                        <span className="flex-1">{label}</span>
                        {id === 'projects' && projects > 0 && (
                          <span className="font-mono text-[10px] tabular-nums text-zinc-600">{projects}</span>
                        )}
                        {id === 'grid' && online > 0 && (
                          <span className="rounded-full bg-green-500/15 px-1.5 font-mono text-[10px] tabular-nums text-green-400">{online}</span>
                        )}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="space-y-3 border-t border-zinc-800/60 p-4">
          <div className="flex items-center gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-3 py-2">
            <span className="relative flex h-2 w-2">
              {online > 0 && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-500 opacity-50" />}
              <span className={`relative inline-flex h-2 w-2 rounded-full ${online > 0 ? 'bg-green-500' : 'bg-zinc-600'}`} />
            </span>
            <span className="text-xs text-zinc-400">
              <span className="font-mono tabular-nums text-zinc-200">{online}</span> agent{online !== 1 ? 's' : ''} online
            </span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1">
              <a href="https://github.com/Getorquesta/orquesta-oss" target="_blank" rel="noopener noreferrer" aria-label="GitHub" className="rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800/60 hover:text-zinc-200">
                <Github className="h-4 w-4" />
              </a>
              <a href="https://github.com/Getorquesta/orquesta-oss#readme" target="_blank" rel="noopener noreferrer" aria-label="Docs" className="rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800/60 hover:text-zinc-200">
                <BookOpen className="h-4 w-4" />
              </a>
              <span className="ml-1 font-mono text-[10px] text-zinc-600">v0.3.0</span>
            </div>
            <button
              onClick={signOut}
              className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-zinc-500 transition-colors hover:bg-zinc-800/60 hover:text-zinc-200"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile top bar with a scrollable tab strip */}
      <header className="sticky top-0 z-50 border-b border-zinc-800/60 bg-zinc-950/80 backdrop-blur-xl md:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <Brand />
          <button onClick={signOut} aria-label="Sign out" className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-800/60 hover:text-zinc-300">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-2" aria-label="Main">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
            <Link
              key={id}
              href={viewHref(id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                active === id
                  ? 'bg-green-500/15 text-green-300 ring-1 ring-inset ring-green-500/30'
                  : 'text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </Link>
          ))}
        </nav>
      </header>

      {children}
    </div>
  )
}

function Brand() {
  return (
    <Link href="/dashboard" className="flex items-center gap-3 transition-opacity hover:opacity-90">
      <div className="relative">
        <Image src="/logo-mark.png" alt="Orquesta" width={30} height={30} className="invert" priority />
        <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-green-500 ring-2 ring-[#09090b]" />
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-base font-bold tracking-tight text-white">Orquesta</span>
        <span className="rounded-md bg-green-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-green-400 ring-1 ring-inset ring-green-500/25">
          OSS
        </span>
      </div>
    </Link>
  )
}
