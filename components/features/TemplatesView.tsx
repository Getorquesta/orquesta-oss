'use client'

import { useEffect, useMemo, useState, type ComponentType } from 'react'
import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { BLUEPRINTS, edgesFor, MAX_TEAM_NAME, type Blueprint, type TemplateIcon } from '@/lib/templates'
import {
  PanelsTopLeft, Server, Bug, BookOpen, Inbox, Eye, Rocket, Headset, Activity,
  BarChart3, Shield, Search, PenLine, CheckCheck, X, Check, Copy, KeyRound,
  ArrowRight, Sparkles, Terminal, AlertTriangle, type LucideProps,
} from 'lucide-react'
import { BatonIcon, BeatPatternIcon, MetronomeIcon, ScoreIcon } from '@/components/icons/orchestra'

const ICONS: Record<TemplateIcon, ComponentType<LucideProps>> = {
  crown: BatonIcon as ComponentType<LucideProps>, layout: PanelsTopLeft, server: Server, bug: Bug, book: BookOpen, inbox: Inbox,
  eye: Eye, rocket: Rocket, headset: Headset, activity: Activity, chart: BarChart3, shield: Shield,
  search: Search, pen: PenLine, check: CheckCheck,
}

interface CreatedAgent {
  agentId: string
  projectId: string
  name: string
  rawToken: string
  starters: string[]
}
interface CreatedTeam {
  teamName: string
  links: number
  agents: CreatedAgent[]
}

export function TemplatesView({ onOpenMesh }: { onOpenMesh?: () => void }) {
  const [open, setOpen] = useState<Blueprint | null>(null)

  return (
    <div className="space-y-6 animate-rise">
      <div className="space-y-1.5">
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-green-400/80">Templates</p>
        <h1 className="text-4xl font-bold tracking-tight text-white">Start from a team</h1>
        <p className="max-w-2xl text-sm text-zinc-400">
          Pick a blueprint and Orquesta creates the whole team in one go: a project per agent with its role
          written into <code className="font-mono text-xs text-zinc-300">CLAUDE.md</code>, an agent token for each,
          and the mesh links that let them hand work to each other.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {BLUEPRINTS.map((bp, i) => (
          <button
            key={bp.id}
            onClick={() => setOpen(bp)}
            style={{ animationDelay: `${i * 60}ms` }}
            className="card-glow elevated group animate-rise relative flex flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/80 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500/60"
          >
            <div className="relative h-40 border-b border-zinc-800/80 bg-zinc-950/60">
              <div className="bg-grid absolute inset-0 opacity-70" />
              <TeamGraph bp={bp} selected={new Set(bp.agents.map((a) => a.id))} compact />
            </div>
            <div className="flex flex-1 flex-col p-5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-lg" aria-hidden>
                  {bp.emoji}
                </span>
                <div>
                  <h3 className="text-base font-semibold text-white">{bp.name}</h3>
                  <p className="font-mono text-[11px] text-zinc-500">
                    {bp.agents.length} agents · {bp.edges.length} links
                  </p>
                </div>
              </div>
              <p className="mt-3 text-sm text-zinc-400">{bp.tagline}</p>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {bp.agents.map((a) => {
                  const Icon = ICONS[a.icon]
                  return (
                    <span key={a.id} className="inline-flex items-center gap-1 rounded-full bg-zinc-800/70 px-2 py-0.5 text-[11px] text-zinc-300 ring-1 ring-inset ring-zinc-700/60">
                      <Icon className="h-3 w-3 text-zinc-500" /> {a.name}
                    </span>
                  )
                })}
              </div>
              <span className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-green-400 transition-colors group-hover:text-green-300">
                Use this template <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </div>
          </button>
        ))}
      </div>

      {open && <TemplateDialog bp={open} onClose={() => setOpen(null)} onOpenMesh={onOpenMesh} />}
    </div>
  )
}

// ── Dialog: configure → created ─────────────────────────────────────────────

function TemplateDialog({ bp, onClose, onOpenMesh }: { bp: Blueprint; onClose: () => void; onOpenMesh?: () => void }) {
  const { toast } = useToast()
  const [teamName, setTeamName] = useState(bp.name)
  const [selected, setSelected] = useState(() => new Set(bp.agents.map((a) => a.id)))
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState<CreatedTeam | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !created) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, created])

  const links = useMemo(() => edgesFor(bp, selected), [bp, selected])

  const toggle = (id: string) => {
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }

  const create = async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/templates/instantiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blueprintId: bp.id, teamName, agentIds: [...selected] }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || 'Could not create the team')
      setCreated(body)
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Could not create the team')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={bp.name}>
      <div className="animate-rise flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-t-2xl border border-zinc-800 bg-zinc-900 shadow-2xl shadow-black/60 sm:rounded-2xl">
        {/* Title bar */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="text-2xl" aria-hidden>{bp.emoji}</span>
            <div>
              <h2 className="text-lg font-bold tracking-tight text-white">{created ? 'Your team is ready' : bp.name}</h2>
              <p className="text-xs text-zinc-500">{created ? `${created.agents.length} agents · ${created.links} mesh links` : bp.tagline}</p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-white" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        {created ? (
          <CreatedPanel team={created} onOpenMesh={() => { onClose(); onOpenMesh?.() }} onClose={onClose} />
        ) : (
          <>
            <div className="grid flex-1 gap-0 overflow-y-auto lg:grid-cols-[1fr_380px]">
              {/* Agents */}
              <div className="space-y-4 p-6">
                <label className="block">
                  <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-500">Team name</span>
                  <input
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    maxLength={MAX_TEAM_NAME}
                    className="mt-1.5 h-10 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white outline-none transition-colors focus:border-green-500/60 focus:ring-2 focus:ring-green-500/20"
                  />
                  <span className="mt-1 block text-[11px] text-zinc-500">
                    Projects are named <span className="font-mono text-zinc-400">{teamName || bp.name} · Agent</span>
                  </span>
                </label>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-500">Agents</span>
                    <span className="font-mono text-[11px] text-zinc-600">{selected.size} of {bp.agents.length}</span>
                  </div>
                  <ul className="space-y-2">
                    {bp.agents.map((a) => {
                      const Icon = ICONS[a.icon]
                      const on = selected.has(a.id)
                      const isHub = a.id === bp.hub
                      return (
                        <li key={a.id}>
                          <button
                            type="button"
                            onClick={() => toggle(a.id)}
                            aria-pressed={on}
                            className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-all ${
                              on
                                ? 'border-green-500/35 bg-green-500/[0.06]'
                                : 'border-zinc-800 bg-zinc-950/40 opacity-60 hover:opacity-90'
                            }`}
                          >
                            <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${on ? 'bg-green-500/15 text-green-300 ring-1 ring-inset ring-green-500/30' : 'bg-zinc-800 text-zinc-500'}`}>
                              <Icon className="h-4 w-4" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-2">
                                <span className="text-sm font-semibold text-white">{a.name}</span>
                                {isHub && <span className="rounded bg-zinc-800 px-1.5 py-px font-mono text-[9px] uppercase tracking-wider text-zinc-400">hub</span>}
                              </span>
                              <span className="mt-0.5 block text-xs text-zinc-400">{a.summary}</span>
                              {on && (
                                <span className="mt-2 block text-[11px] leading-relaxed text-zinc-500">
                                  {a.does.slice(0, 2).join(' · ')}
                                </span>
                              )}
                            </span>
                            <span className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${on ? 'border-green-500 bg-green-500 text-zinc-950' : 'border-zinc-700'}`}>
                              {on && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              </div>

              {/* Preview */}
              <aside className="border-t border-zinc-800 bg-zinc-950/50 p-6 lg:border-l lg:border-t-0">
                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-500">What gets created</p>
                <div className="relative mt-3 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
                  <div className="bg-grid absolute inset-0 opacity-60" />
                  <TeamGraph bp={bp} selected={selected} />
                </div>
                <ul className="mt-4 space-y-2.5 text-sm">
                  <Summary icon={<ScoreIcon className="h-3.5 w-3.5" />} label={`${selected.size} project${selected.size === 1 ? '' : 's'}`} hint="each with its role as CLAUDE.md" />
                  <Summary icon={<KeyRound className="h-3.5 w-3.5" />} label={`${selected.size} agent token${selected.size === 1 ? '' : 's'}`} hint="shown once, after creation" />
                  <Summary icon={<BeatPatternIcon className="h-3.5 w-3.5" />} label={`${links.length} mesh link${links.length === 1 ? '' : 's'}`} hint="who may hand work to whom" />
                </ul>
                {links.length > 0 && (
                  <ul className="mt-4 space-y-1 border-t border-zinc-800 pt-3">
                    {links.map((e) => (
                      <li key={`${e.from}>${e.to}`} className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                        <span className="text-zinc-300">{bp.agents.find((a) => a.id === e.from)?.name}</span>
                        <ArrowRight className="h-3 w-3 text-green-500/70" />
                        <span className="text-zinc-300">{bp.agents.find((a) => a.id === e.to)?.name}</span>
                        <span className="truncate text-zinc-600">— {e.why}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </aside>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-zinc-800 bg-zinc-900 px-6 py-4">
              <p className="hidden text-xs text-zinc-500 sm:block">You can edit every role and link afterwards.</p>
              <div className="ml-auto flex gap-2">
                <Button variant="ghost" onClick={onClose}>Cancel</Button>
                <Button variant="gradient" onClick={create} loading={busy} disabled={selected.size === 0 || !teamName.trim()}>
                  <Sparkles className="h-4 w-4" />
                  Create {selected.size} agent{selected.size === 1 ? '' : 's'}
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function Summary({ icon, label, hint }: { icon: React.ReactNode; label: string; hint: string }) {
  return (
    <li className="flex items-start gap-2.5">
      <span className="mt-0.5 text-green-500/80">{icon}</span>
      <span>
        <span className="font-medium text-zinc-200">{label}</span>
        <span className="block text-[11px] text-zinc-500">{hint}</span>
      </span>
    </li>
  )
}

// ── After creation: tokens + connect commands ───────────────────────────────

function useCopy() {
  const { toast } = useToast()
  const [copied, setCopied] = useState<string | null>(null)
  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1600)
    } catch {
      toast('error', 'Clipboard not available — select the text and copy it')
    }
  }
  return { copied, copy }
}

function CreatedPanel({ team, onOpenMesh, onClose }: { team: CreatedTeam; onOpenMesh: () => void; onClose: () => void }) {
  const { copied, copy } = useCopy()
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'
  const cmd = (a: CreatedAgent) => `ORQUESTA_URL=${origin} node agent/index.js --token ${a.rawToken}`
  const script = [
    '#!/bin/sh',
    `# ${team.teamName} — start every agent (run from your orquesta-oss checkout)`,
    ...team.agents.map((a) => `${cmd(a)} &  # ${a.name}`),
    'wait',
    '',
  ].join('\n')

  return (
    <>
      <div className="flex-1 space-y-4 overflow-y-auto p-6">
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <p className="text-xs leading-relaxed text-amber-100/80">
            These agent tokens are shown <strong className="text-amber-200">only once</strong>. Copy the start script or each
            command now — you can always mint new tokens from a project&apos;s Tokens tab.
          </p>
        </div>

        <ul className="space-y-2.5">
          {team.agents.map((a, i) => (
            <li key={a.projectId} className="animate-rise rounded-xl border border-zinc-800 bg-zinc-950/50 p-4" style={{ animationDelay: `${i * 50}ms` }}>
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-green-500/15 text-green-300">
                    <Check className="h-3.5 w-3.5" strokeWidth={3} />
                  </span>
                  <a href={`/dashboard/projects/${a.projectId}`} className="truncate text-sm font-semibold text-white hover:text-green-300">{a.name}</a>
                </div>
                <button
                  onClick={() => copy(a.projectId, cmd(a))}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-zinc-700 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:border-zinc-600 hover:bg-zinc-800 hover:text-white"
                >
                  {copied === a.projectId ? <Check className="h-3 w-3 text-green-400" /> : <Copy className="h-3 w-3" />}
                  {copied === a.projectId ? 'Copied' : 'Copy command'}
                </button>
              </div>
              <pre className="mt-2.5 overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-[11px] text-green-400">{cmd(a)}</pre>
              {a.starters[0] && (
                <p className="mt-2 text-[11px] text-zinc-500">
                  Try first: <span className="text-zinc-300">&ldquo;{a.starters[0]}&rdquo;</span>
                </p>
              )}
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 bg-zinc-900 px-6 py-4">
        <Button variant="outline" onClick={() => copy('script', script)}>
          {copied === 'script' ? <Check className="h-4 w-4 text-green-400" /> : <Terminal className="h-4 w-4" />}
          {copied === 'script' ? 'Copied' : 'Copy start script'}
        </Button>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose}>Done</Button>
          <Button variant="gradient" onClick={onOpenMesh}>
            <BeatPatternIcon className="h-4 w-4" /> Open the mesh
          </Button>
        </div>
      </div>
    </>
  )
}

// ── Mini org chart ───────────────────────────────────────────────────────────

function TeamGraph({ bp, selected, compact }: { bp: Blueprint; selected: Set<string>; compact?: boolean }) {
  const W = 360
  const H = compact ? 160 : 230
  const r = compact ? 15 : 19
  const pos = useMemo(() => {
    const m = new Map<string, { x: number; y: number }>()
    const others = bp.agents.filter((a) => a.id !== bp.hub)
    m.set(bp.hub, { x: W / 2, y: H / 2 })
    const rx = compact ? 128 : 125
    const ry = compact ? 54 : 78
    others.forEach((a, i) => {
      const ang = -Math.PI / 2 + ((i + 0.5) / others.length) * Math.PI * 2
      m.set(a.id, { x: W / 2 + rx * Math.cos(ang), y: H / 2 + ry * Math.sin(ang) })
    })
    return m
  }, [bp, compact, H])

  const markerId = `tg-arrow-${bp.id}-${compact ? 'c' : 'f'}`
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="relative block h-full w-full" aria-hidden>
      <defs>
        <marker id={markerId} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill="#34d399" />
        </marker>
      </defs>
      {bp.edges.map((e) => {
        const a = pos.get(e.from)!
        const b = pos.get(e.to)!
        const on = selected.has(e.from) && selected.has(e.to)
        const dx = b.x - a.x
        const dy = b.y - a.y
        const len = Math.hypot(dx, dy) || 1
        const ux = dx / len
        const uy = dy / len
        const bend = Math.min(18, len * 0.12)
        const mx = (a.x + b.x) / 2 - uy * bend
        const my = (a.y + b.y) / 2 + ux * bend
        return (
          <path
            key={`${e.from}>${e.to}`}
            d={`M ${a.x + ux * (r + 2)} ${a.y + uy * (r + 2)} Q ${mx} ${my} ${b.x - ux * (r + 6)} ${b.y - uy * (r + 6)}`}
            fill="none"
            stroke={on ? 'rgba(52,211,153,0.6)' : '#232831'}
            strokeWidth={1.4}
            markerEnd={on ? `url(#${markerId})` : undefined}
            className="transition-all duration-300"
          />
        )
      })}
      {bp.agents.map((a) => {
        const p = pos.get(a.id)!
        const on = selected.has(a.id)
        const Icon = ICONS[a.icon]
        const hub = a.id === bp.hub
        const rr = hub ? r + 4 : r
        return (
          <g key={a.id} transform={`translate(${p.x} ${p.y})`} opacity={on ? 1 : 0.28} className="transition-opacity duration-300">
            {hub && on && <circle r={rr + 7} fill="#14c48a" className="mesh-pulse" />}
            <circle r={rr} fill={on ? '#0c1813' : '#14171d'} stroke={on ? 'rgba(52,211,153,0.6)' : '#333a45'} strokeWidth={1.5} />
            <foreignObject x={-8} y={-8} width={16} height={16}>
              <Icon className={on ? 'h-4 w-4 text-green-300' : 'h-4 w-4 text-zinc-500'} />
            </foreignObject>
            {!compact && (
              <text y={rr + 13} textAnchor="middle" fontSize={10} fontWeight={600} fill={on ? '#cfd4de' : '#545c69'}>
                {a.name}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}
