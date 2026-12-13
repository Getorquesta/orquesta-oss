'use client'

import {
  useCallback, useEffect, useMemo, useRef, useState,
  type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode,
} from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/components/ui/toast'
import { formatRelative } from '@/lib/utils'
import {
  ArrowRight, Link2, Send, Trash2, RefreshCw, Terminal, Activity, Cable, Search,
  CheckCircle2, XCircle, Loader2, Bot, User, ChevronDown, ChevronUp, Check, X,
  Maximize2, Plus, Minus, Wifi, Radio,
} from 'lucide-react'
import { BeatPatternIcon } from '@/components/icons/orchestra'

// ── Types (mirror /api/mesh) ─────────────────────────────────────────────────

interface MeshProject {
  id: string
  name: string
  description: string | null
  role: string
  canManage: boolean
  online: boolean
}
interface MeshLink {
  id: string
  fromProjectId: string
  toProjectId: string
  note: string | null
  createdBy: string
  createdAt: string
}
interface MeshRequest {
  id: string
  fromProjectId: string
  toProjectId: string
  from: 'agent' | 'user'
  content: string
  status: 'pending' | 'running' | 'completed' | 'failed'
  response: string | null
  createdAt: string
  completedAt: string | null
}
interface MeshData {
  projects: MeshProject[]
  links: MeshLink[]
  requests: MeshRequest[]
}

// World coordinates of the canvas; the view pans and zooms over them.
const W = 1000
const H = 640
const NODE = 76 // node tile size
const R = NODE / 2

export function MeshView() {
  const { toast } = useToast()
  const [data, setData] = useState<MeshData | null>(null)
  const [loading, setLoading] = useState(true)
  const [focus, setFocus] = useState<string | null>(null)
  const [hoverLink, setHoverLink] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [draft, setDraft] = useState<{ from: string; to?: string } | null>(null)
  const [onlyOnline, setOnlyOnline] = useState(false)
  const [onlyLive, setOnlyLive] = useState(false)
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<'activity' | 'send'>('activity')

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/mesh')
      if (res.ok) setData(await res.json())
    } finally {
      setLoading(false)
    }
  }, [])

  // Poll faster while something is in flight so responses land promptly.
  const inFlight = data?.requests.some((r) => r.status === 'running' || r.status === 'pending') ?? false
  useEffect(() => {
    load()
    const t = setInterval(load, inFlight ? 3000 : 10000)
    return () => clearInterval(t)
  }, [load, inFlight])

  const projects = useMemo(() => data?.projects ?? [], [data])
  const links = useMemo(() => data?.links ?? [], [data])
  const requests = useMemo(() => data?.requests ?? [], [data])
  const byId = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])
  const name = (id: string) => byId.get(id)?.name ?? 'Unknown project'

  const running = useMemo(() => {
    const s = new Set<string>()
    for (const r of requests) if (r.status === 'running' || r.status === 'pending') s.add(`${r.fromProjectId}>${r.toProjectId}`)
    return s
  }, [requests])

  const stats = {
    agents: projects.length,
    online: projects.filter((p) => p.online).length,
    links: links.length,
    live: running.size,
    answered: requests.filter((r) => r.status === 'completed').length,
    failed: requests.filter((r) => r.status === 'failed').length,
  }

  // Connect mode: first click picks who asks, second picks who does the work.
  const pickNode = (id: string) => {
    if (!connecting) {
      setFocus((f) => (f === id ? null : id))
      return
    }
    if (!draft) {
      setDraft({ from: id })
      return
    }
    if (draft.from === id) {
      setDraft(null)
      return
    }
    if (!byId.get(id)?.canManage) {
      toast('error', 'Only projects you administer can be on the receiving end')
      return
    }
    if (links.some((l) => l.fromProjectId === draft.from && l.toProjectId === id)) {
      toast('error', 'That link already exists')
      return
    }
    setDraft({ from: draft.from, to: id })
  }

  const stopConnecting = () => {
    setConnecting(false)
    setDraft(null)
  }

  useEffect(() => {
    if (!connecting) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') stopConnecting() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [connecting])

  const removeLink = async (link: MeshLink) => {
    if (!confirm(`Stop "${name(link.fromProjectId)}" from asking "${name(link.toProjectId)}"?`)) return
    const res = await fetch(`/api/mesh/links/${link.id}`, { method: 'DELETE' })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) toast('error', body.error || 'Could not remove the link')
    else toast('success', 'Link removed')
    load()
  }

  // Filters shape what the canvas shows; the data itself stays whole.
  const q = query.trim().toLowerCase()
  const visibleProjects = projects.filter((p) => !onlyOnline || p.online)
  const visibleIds = new Set(visibleProjects.map((p) => p.id))
  const visibleLinks = links.filter(
    (l) => visibleIds.has(l.fromProjectId) && visibleIds.has(l.toProjectId)
      && (!onlyLive || running.has(`${l.fromProjectId}>${l.toProjectId}`)),
  )
  const matches = q ? new Set(projects.filter((p) => p.name.toLowerCase().includes(q)).map((p) => p.id)) : null
  const visibleRequests = focus ? requests.filter((r) => r.fromProjectId === focus || r.toProjectId === focus) : requests

  if (loading) {
    return <div className="h-full animate-pulse bg-zinc-900/30" />
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* ── Top bar ── */}
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-zinc-800/70 bg-zinc-950/60 px-5 py-3 backdrop-blur">
        <div className="leading-tight">
          <p className="font-mono text-[10px] uppercase tracking-[0.25em] text-zinc-500">Coordination</p>
          <h1 className="text-lg font-semibold tracking-tight text-white">Agent Mesh</h1>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant={connecting ? 'gradient' : 'outline'}
            onClick={() => (connecting ? stopConnecting() : setConnecting(true))}
            disabled={projects.length < 2}
          >
            <Cable className="h-3.5 w-3.5" /> {connecting ? 'Connecting…' : 'Connect'}
          </Button>
          <Button size="sm" variant="ghost" onClick={load} aria-label="Refresh">
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
        <dl className="ml-auto flex flex-wrap items-baseline gap-x-5 gap-y-1 font-mono text-[11px] text-zinc-500">
          <InlineStat label="Agents" value={stats.agents} extra={<><span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-green-400" /> <span className="text-green-400/90">{stats.online} online</span></>} />
          <InlineStat label="Links" value={stats.links} />
          <InlineStat label="In flight" value={stats.live} tone={stats.live ? 'text-sky-300' : undefined} />
          <InlineStat label="Answered" value={stats.answered} tone={stats.answered ? 'text-green-400' : undefined} />
          <InlineStat label="Failed" value={stats.failed} tone={stats.failed ? 'text-red-400' : undefined} />
        </dl>
      </header>

      {projects.length < 2 ? (
        <div className="flex-1 overflow-auto p-6"><EmptyMesh /></div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[264px_minmax(0,1fr)_360px]">
          {/* ── Left rail ── */}
          <aside className="hidden min-h-0 flex-col gap-5 overflow-y-auto border-r border-zinc-800/70 bg-zinc-950/40 p-4 lg:flex">
            <GettingStarted
              steps={[
                { done: links.length > 0, title: 'Connect two agents', body: 'Press Connect, then click who asks and who does the work.', action: !links.length && !connecting ? () => setConnecting(true) : undefined },
                { done: stats.online > 0, title: 'Bring an agent online', body: 'Start the agent on any machine with the project’s token.' },
                { done: requests.length > 0, title: 'Send the first request', body: 'From the Send tab, or let an agent run mesh ask.', action: links.length && !requests.length ? () => setTab('send') : undefined },
              ]}
            />

            <section>
              <RailTitle title="Links" count={links.length} />
              {links.length === 0 ? (
                <p className="px-1 text-xs text-zinc-600">Nothing connected yet. Anything not connected is denied.</p>
              ) : (
                <ul className="space-y-0.5">
                  {links.map((l) => {
                    const canRemove = byId.get(l.fromProjectId)?.canManage || byId.get(l.toProjectId)?.canManage
                    const live = running.has(`${l.fromProjectId}>${l.toProjectId}`)
                    return (
                      <li
                        key={l.id}
                        onMouseEnter={() => setHoverLink(l.id)}
                        onMouseLeave={() => setHoverLink(null)}
                        className={`group flex items-center gap-2 rounded-lg px-2 py-2 transition-colors ${hoverLink === l.id ? 'bg-green-500/[0.07]' : 'hover:bg-zinc-800/40'}`}
                      >
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${live ? 'animate-pulse bg-sky-400' : 'bg-zinc-700'}`} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1 text-xs">
                            <span className="truncate text-zinc-300">{shortName(name(l.fromProjectId))}</span>
                            <ArrowRight className="h-3 w-3 shrink-0 text-zinc-600" />
                            <span className="truncate text-zinc-300">{shortName(name(l.toProjectId))}</span>
                          </div>
                          {l.note && <p className="truncate text-[10px] text-zinc-600">{l.note}</p>}
                        </div>
                        {canRemove && (
                          <button
                            onClick={() => removeLink(l)}
                            aria-label="Remove link"
                            className="rounded p-1 text-zinc-600 opacity-0 transition-all hover:bg-red-500/10 hover:text-red-400 focus:opacity-100 group-hover:opacity-100"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>

            <AgentUsage />
          </aside>

          {/* ── Canvas ── */}
          <section className="relative min-h-[520px] overflow-hidden bg-[#0b0c0f]">
            <div
              className="pointer-events-none absolute inset-0 opacity-70"
              style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.075) 1px, transparent 1px)', backgroundSize: '22px 22px' }}
            />
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_40%,rgba(20,196,138,0.06),transparent_60%)]" />

            {/* Banner */}
            <div className="pointer-events-none absolute inset-x-0 top-4 z-10 flex justify-center px-4">
              {connecting ? (
                <div className="pointer-events-auto flex items-center gap-3 rounded-lg border border-green-500/30 bg-zinc-950/90 px-3.5 py-2 text-xs text-zinc-300 shadow-lg shadow-black/40 backdrop-blur">
                  <Cable className="h-3.5 w-3.5 text-green-400" />
                  {!draft ? 'Click the agent that asks.' : !draft.to ? <>Now click who does the work for <b className="text-white">{shortName(name(draft.from))}</b>.</> : 'Add a reason and allow it.'}
                  <button onClick={stopConnecting} className="font-mono text-[11px] text-zinc-500 hover:text-white">esc</button>
                </div>
              ) : links.length === 0 ? (
                <p className="rounded-lg border border-zinc-800 bg-zinc-950/80 px-3.5 py-2 text-xs text-zinc-400 backdrop-blur">
                  No links yet: use <b className="text-zinc-200">Connect</b> to choose who may talk to whom. Anything not connected is denied.
                </p>
              ) : focus ? (
                <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/85 px-3 py-1.5 text-xs text-zinc-400 backdrop-blur">
                  Showing traffic for <b className="text-white">{name(focus)}</b>
                  <button onClick={() => setFocus(null)} aria-label="Clear focus" className="rounded p-0.5 text-zinc-500 hover:text-white"><X className="h-3 w-3" /></button>
                </div>
              ) : null}
            </div>

            {draft?.to && (
              <LinkConfirm
                from={byId.get(draft.from)!}
                to={byId.get(draft.to)!}
                onCancel={() => setDraft(null)}
                onDone={() => { stopConnecting(); load() }}
              />
            )}

            <MeshCanvas
              projects={visibleProjects}
              links={visibleLinks}
              running={running}
              focus={focus}
              matches={matches}
              hoverLink={hoverLink}
              connectFrom={draft?.from ?? null}
              connecting={connecting}
              onPick={pickNode}
              onHoverLink={setHoverLink}
            />

            {/* Bottom toolbar + legend */}
            <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col items-center gap-2 px-4 pb-3">
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <ToolChip on={onlyOnline} onClick={() => setOnlyOnline((v) => !v)} icon={<Wifi className="h-3.5 w-3.5" />} label="Online only" />
                <ToolChip on={onlyLive} onClick={() => setOnlyLive((v) => !v)} icon={<Radio className="h-3.5 w-3.5" />} label="Live traffic" />
                <label className="flex h-9 items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/85 px-3 text-xs text-zinc-400 backdrop-blur focus-within:border-green-500/50">
                  <Search className="h-3.5 w-3.5 text-zinc-500" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search agent…"
                    className="w-32 bg-transparent text-zinc-200 outline-none placeholder:text-zinc-600"
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 font-mono text-[10px] text-zinc-500">
                <span className="flex items-center gap-1.5"><span className="h-px w-5 bg-zinc-500" /> link · who may ask whom</span>
                <span className="flex items-center gap-1.5"><span className="h-0.5 w-5 rounded bg-gradient-to-r from-sky-400/0 via-sky-300 to-sky-400/0" /> request in flight</span>
                <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-green-400" /> agent online</span>
              </div>
            </div>
          </section>

          {/* ── Right panel ── */}
          <aside className="flex min-h-0 flex-col border-l border-zinc-800/70 bg-zinc-950/40">
            <div className="flex items-center justify-between gap-3 border-b border-zinc-800/70 px-4 py-3">
              <p className="text-sm font-semibold text-white">Activity</p>
              <div className="flex rounded-lg border border-zinc-800 bg-zinc-900/60 p-0.5">
                <TabButton on={tab === 'activity'} onClick={() => setTab('activity')} icon={<Activity className="h-3.5 w-3.5" />} label="Requests" />
                <TabButton on={tab === 'send'} onClick={() => setTab('send')} icon={<Send className="h-3.5 w-3.5" />} label="Send" />
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {tab === 'send' ? (
                <RequestComposer projects={projects} links={links} defaultFrom={focus} onDone={() => { setTab('activity'); load() }} />
              ) : visibleRequests.length === 0 ? (
                <div className="px-6 py-14 text-center">
                  <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900">
                    <Activity className="h-4 w-4 text-zinc-500" />
                  </div>
                  <p className="text-sm font-medium text-zinc-200">No agent-to-agent requests yet</p>
                  <p className="mx-auto mt-1 max-w-[16rem] text-xs text-zinc-500">
                    They appear here as soon as one agent asks another — or send one yourself.
                  </p>
                  {links.length > 0 && (
                    <Button size="sm" variant="outline" className="mt-4" onClick={() => setTab('send')}>
                      <Send className="h-3.5 w-3.5" /> Send a request
                    </Button>
                  )}
                </div>
              ) : (
                <ul className="divide-y divide-zinc-800/70">
                  {visibleRequests.map((r) => <RequestRow key={r.id} request={r} name={name} />)}
                </ul>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}

// ── Canvas ───────────────────────────────────────────────────────────────────

/** Calm, distinct tile colours; a project keeps its colour across visits. */
const PALETTE = [
  { fill: '#0f2a22', stroke: '#34d399', text: '#6ee7b7' },
  { fill: '#0f2233', stroke: '#38bdf8', text: '#7dd3fc' },
  { fill: '#241a33', stroke: '#a78bfa', text: '#c4b5fd' },
  { fill: '#2f230d', stroke: '#f59e0b', text: '#fcd34d' },
  { fill: '#2f1420', stroke: '#fb7185', text: '#fda4af' },
  { fill: '#0f2b2d', stroke: '#22d3ee', text: '#67e8f9' },
]
function colorFor(id: string) {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return PALETTE[h % PALETTE.length]
}

function layout(n: number) {
  const cx = W / 2
  const cy = H / 2 - 10
  if (n === 1) return [{ x: cx, y: cy }]
  if (n === 2) return [{ x: cx - 200, y: cy }, { x: cx + 200, y: cy }]
  const rx = Math.min(W / 2 - 130, 150 + n * 26)
  const ry = Math.min(H / 2 - 120, 110 + n * 18)
  return Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (i / n) * Math.PI * 2
    return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) }
  })
}

/** Distance from a square tile's centre to its edge along direction (ux, uy). */
function toEdge(ux: number, uy: number) {
  return R / Math.max(Math.abs(ux), Math.abs(uy), 0.0001)
}

function edgePath(a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  // Bow every edge to its right, so A→B and B→A never overlap.
  const bend = Math.min(56, len * 0.16)
  const mx = (a.x + b.x) / 2 - uy * bend
  const my = (a.y + b.y) / 2 + ux * bend
  const s = toEdge(ux, uy) + 6
  const e = toEdge(ux, uy) + 12
  return `M ${a.x + ux * s} ${a.y + uy * s} Q ${mx} ${my} ${b.x - ux * e} ${b.y - uy * e}`
}

function shortName(name: string) {
  return name.includes('·') ? name.slice(name.lastIndexOf('·') + 1).trim() : name
}

function initials(name: string) {
  // Template teams are named "Team · Role": the role is what tells nodes apart.
  const parts = shortName(name).split(/[\s\-_.]+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? parts[0]?.[1] ?? '')).toUpperCase()
}

function MeshCanvas({
  projects, links, running, focus, matches, hoverLink, connectFrom, connecting, onPick, onHoverLink,
}: {
  projects: MeshProject[]
  links: MeshLink[]
  running: Set<string>
  focus: string | null
  matches: Set<string> | null
  hoverLink: string | null
  connectFrom: string | null
  connecting: boolean
  onPick: (id: string) => void
  onHoverLink: (id: string | null) => void
}) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [view, setView] = useState({ x: 0, y: 0, k: 1 })
  const drag = useRef<{ px: number; py: number; x: number; y: number; moved: boolean } | null>(null)

  const pos = useMemo(() => {
    const pts = layout(projects.length)
    return new Map(projects.map((p, i) => [p.id, pts[i]]))
  }, [projects])

  // Screen → world scale, so drags and zooms track the pointer exactly.
  const scale = () => {
    const r = svgRef.current?.getBoundingClientRect()
    return r ? Math.max(W / r.width, H / r.height) : 1
  }

  const zoomBy = (f: number, cx = W / 2, cy = H / 2) =>
    setView((v) => {
      const k = Math.min(2.5, Math.max(0.5, v.k * f))
      return { k, x: cx - ((cx - v.x) * k) / v.k, y: cy - ((cy - v.y) * k) / v.k }
    })

  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const s = Math.max(W / r.width, H / r.height)
      const cx = (e.clientX - r.left) * s - (r.width * s - W) / 2
      const cy = (e.clientY - r.top) * s - (r.height * s - H) / 2
      zoomBy(Math.exp(-e.deltaY * 0.0015), cx, cy)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const onDown = (e: ReactPointerEvent) => {
    drag.current = { px: e.clientX, py: e.clientY, x: view.x, y: view.y, moved: false }
  }
  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.px
    const dy = e.clientY - d.py
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    if (!d.moved) (e.currentTarget as Element).setPointerCapture(e.pointerId)
    d.moved = true
    const s = scale()
    setView((v) => ({ ...v, x: d.x + dx * s, y: d.y + dy * s }))
  }
  const onUp = () => {
    setTimeout(() => { drag.current = null }, 0)
  }
  const click = (id: string) => {
    if (drag.current?.moved) return
    onPick(id)
  }

  const neighbours = (id: string) =>
    links.some((l) => (l.fromProjectId === focus && l.toProjectId === id) || (l.toProjectId === focus && l.fromProjectId === id))
  const touches = (l: MeshLink) => !focus || l.fromProjectId === focus || l.toProjectId === focus

  return (
    <>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        className={`absolute inset-0 h-full w-full select-none touch-none ${connecting ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}`}
        role="img"
        aria-label="Agent mesh topology"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={onUp}
      >
        <defs>
          <marker id="mesh-arrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 z" fill="#4b5361" />
          </marker>
          <marker id="mesh-arrow-on" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 z" fill="#7dd3fc" />
          </marker>
          <filter id="mesh-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="5" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          <filter id="mesh-shadow" x="-40%" y="-40%" width="180%" height="180%">
            <feDropShadow dx="0" dy="8" stdDeviation="10" floodColor="#000" floodOpacity="0.55" />
          </filter>
        </defs>

        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {/* Edges */}
          {links.map((l) => {
            const a = pos.get(l.fromProjectId)
            const b = pos.get(l.toProjectId)
            if (!a || !b) return null
            const live = running.has(`${l.fromProjectId}>${l.toProjectId}`)
            const lit = live || hoverLink === l.id
            const d = edgePath(a, b)
            return (
              <g
                key={l.id}
                opacity={touches(l) ? 1 : 0.12}
                className="transition-opacity duration-300"
                onMouseEnter={() => onHoverLink(l.id)}
                onMouseLeave={() => onHoverLink(null)}
              >
                <title>{`${l.note ? `${l.note} — ` : ''}allowed by ${l.createdBy}`}</title>
                <path d={d} stroke="transparent" strokeWidth={16} fill="none" />
                <path
                  d={d}
                  fill="none"
                  stroke={lit ? '#7dd3fc' : '#3a414d'}
                  strokeWidth={lit ? 2 : 1.4}
                  strokeDasharray={lit ? undefined : '1 0'}
                  markerEnd={`url(#${lit ? 'mesh-arrow-on' : 'mesh-arrow'})`}
                  className="transition-colors duration-200"
                />
                {live && <path d={d} fill="none" stroke="#e0f2fe" strokeWidth={3} strokeLinecap="round" className="mesh-flow" filter="url(#mesh-glow)" />}
              </g>
            )
          })}

          {/* Nodes */}
          {projects.map((p) => {
            const c = pos.get(p.id)!
            const col = colorFor(p.id)
            const selected = focus === p.id || connectFrom === p.id
            const dim = (focus && focus !== p.id && !neighbours(p.id)) || (matches && !matches.has(p.id))
            const found = matches?.has(p.id)
            return (
              <g
                key={p.id}
                transform={`translate(${c.x} ${c.y})`}
                opacity={dim ? 0.25 : 1}
                className="cursor-pointer transition-opacity duration-300"
                onClick={() => click(p.id)}
                role="button"
                aria-label={`${p.name}, agent ${p.online ? 'online' : 'offline'}`}
              >
                <title>{p.name}{p.description ? ` — ${p.description}` : ''}</title>
                {p.online && (
                  <rect x={-R - 9} y={-R - 9} width={NODE + 18} height={NODE + 18} rx={26} fill={col.stroke} opacity={0.1} className="mesh-pulse" />
                )}
                {(selected || found) && (
                  <rect x={-R - 6} y={-R - 6} width={NODE + 12} height={NODE + 12} rx={23} fill="none" stroke={col.stroke} strokeWidth={1.5} strokeDasharray={connectFrom === p.id ? '5 4' : undefined} opacity={0.9} />
                )}
                <rect
                  x={-R} y={-R} width={NODE} height={NODE} rx={19}
                  fill={p.online ? col.fill : '#16191f'}
                  stroke={p.online ? col.stroke : '#363c47'}
                  strokeOpacity={p.online ? 0.75 : 1}
                  strokeWidth={2}
                  filter="url(#mesh-shadow)"
                />
                <rect x={-R + 2} y={-R + 2} width={NODE - 4} height={NODE / 2} rx={17} fill="#fff" opacity={0.035} />
                <text textAnchor="middle" dominantBaseline="central" fontSize={24} fontWeight={700} letterSpacing={0.5} fill={p.online ? col.text : '#8a92a0'}>
                  {initials(p.name)}
                </text>
                <circle cx={R - 7} cy={-R + 7} r={7} fill={p.online ? '#22c55e' : '#4b5361'} stroke="#0b0c0f" strokeWidth={3} />
                <text y={R + 24} textAnchor="middle" fontSize={16} fontWeight={600} fill={selected ? '#ffffff' : '#e4e7ec'} stroke="#0b0c0f" strokeWidth={6} strokeLinejoin="round" paintOrder="stroke">
                  {(() => { const n = shortName(p.name); return n.length > 20 ? `${n.slice(0, 19)}…` : n })()}
                </text>
                <text y={R + 42} textAnchor="middle" fontSize={11} fill="#6b7280" stroke="#0b0c0f" strokeWidth={5} strokeLinejoin="round" paintOrder="stroke" className="font-mono">
                  {p.online ? 'online' : 'offline'}{p.name.includes('·') ? ` · ${p.name.slice(0, p.name.indexOf('·')).trim()}` : ''}
                </text>
              </g>
            )
          })}
        </g>
      </svg>

      {/* Zoom controls */}
      <div className="absolute right-3 top-3 z-10 flex flex-col overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950/85 backdrop-blur">
        <IconBtn label="Zoom in" onClick={() => zoomBy(1.2)}><Plus className="h-3.5 w-3.5" /></IconBtn>
        <IconBtn label="Zoom out" onClick={() => zoomBy(1 / 1.2)}><Minus className="h-3.5 w-3.5" /></IconBtn>
        <IconBtn label="Fit to screen" onClick={() => setView({ x: 0, y: 0, k: 1 })}><Maximize2 className="h-3.5 w-3.5" /></IconBtn>
      </div>
    </>
  )
}

// ── Connect: confirm a new link ──────────────────────────────────────────────

function LinkConfirm({ from, to, onCancel, onDone }: { from: MeshProject; to: MeshProject; onCancel: () => void; onDone: () => void }) {
  const { toast } = useToast()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const res = await fetch('/api/mesh/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromProjectId: from.id, toProjectId: to.id, note }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || 'Could not create the link')
      toast('success', `${shortName(from.name)} can now ask ${shortName(to.name)}`)
      onDone()
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Could not create the link')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      onSubmit={submit}
      className="animate-rise absolute left-1/2 top-16 z-20 w-[min(26rem,calc(100%-2rem))] -translate-x-1/2 rounded-xl border border-zinc-800 bg-zinc-950/95 p-4 shadow-2xl shadow-black/60 backdrop-blur"
    >
      <div className="mb-3 flex items-center gap-2 text-sm">
        <span className="font-semibold text-white">{shortName(from.name)}</span>
        <ArrowRight className="h-4 w-4 text-green-400" />
        <span className="font-semibold text-white">{shortName(to.name)}</span>
        <span className="ml-auto font-mono text-[10px] uppercase tracking-wider text-zinc-500">new link</span>
      </div>
      <input
        autoFocus
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Why? (optional) — e.g. API changes the UI needs"
        maxLength={280}
        className={inputCls}
      />
      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="text-[11px] text-zinc-500">One-way: {shortName(to.name)} can’t ask back unless you allow it.</p>
        <div className="flex shrink-0 gap-1.5">
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button type="submit" size="sm" variant="gradient" loading={busy}><Link2 className="h-3.5 w-3.5" /> Allow</Button>
        </div>
      </div>
    </form>
  )
}

// ── Send a request ───────────────────────────────────────────────────────────

const inputCls =
  'h-9 w-full min-w-0 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-sm text-zinc-200 outline-none transition-colors placeholder:text-zinc-600 focus:border-green-500/60 focus:ring-2 focus:ring-green-500/20'

function ProjectSelect({ value, onChange, options, placeholder }: {
  value: string
  onChange: (v: string) => void
  options: MeshProject[]
  placeholder: string
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>
      <option value="">{placeholder}</option>
      {options.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  )
}

function RequestComposer({ projects, links, defaultFrom, onDone }: {
  projects: MeshProject[]
  links: MeshLink[]
  defaultFrom: string | null
  onDone: () => void
}) {
  const { toast } = useToast()
  const senders = projects.filter((p) => links.some((l) => l.fromProjectId === p.id))
  const [from, setFrom] = useState(defaultFrom && senders.some((s) => s.id === defaultFrom) ? defaultFrom : '')
  const [to, setTo] = useState('')
  const [content, setContent] = useState('')
  const [busy, setBusy] = useState(false)

  const targets = projects.filter((p) => links.some((l) => l.fromProjectId === from && l.toProjectId === p.id))
  const target = projects.find((p) => p.id === to)

  useEffect(() => {
    if (to && !targets.some((t) => t.id === to)) setTo('')
  }, [from]) // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const res = await fetch('/api/mesh/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromProjectId: from, toProjectId: to, content }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || 'Could not send the request')
      toast('success', target?.online ? 'Request sent — the agent is on it' : 'Request queued — no agent is online there yet')
      setContent('')
      onDone()
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Could not send the request')
    } finally {
      setBusy(false)
    }
  }

  if (senders.length === 0) {
    return <p className="p-5 text-sm text-zinc-500">Connect two agents first — requests travel only over links.</p>
  }

  return (
    <form onSubmit={submit} className="space-y-3 p-4">
      <p className="text-xs text-zinc-500">Ask one agent to do something for another, as if it had asked itself.</p>
      <div className="space-y-2">
        <ProjectSelect value={from} onChange={setFrom} options={senders} placeholder="From…" />
        <ProjectSelect value={to} onChange={setTo} options={targets} placeholder={from ? 'To…' : 'Pick a sender first'} />
      </div>
      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
        rows={5}
        placeholder="Add a /health endpoint that returns the build SHA."
        className="w-full resize-none rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-200 outline-none transition-colors placeholder:text-zinc-600 focus:border-green-500/60 focus:ring-2 focus:ring-green-500/20"
      />
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-1.5 text-[11px] text-zinc-500">
          {target && (
            <>
              <span className={`h-1.5 w-1.5 rounded-full ${target.online ? 'bg-green-400' : 'bg-zinc-600'}`} />
              {target.online ? 'agent online' : 'no agent online — it will wait'}
            </>
          )}
        </span>
        <Button type="submit" size="sm" loading={busy} disabled={!from || !to || !content.trim()}>
          <Send className="h-3.5 w-3.5" /> Send
        </Button>
      </div>
    </form>
  )
}

// ── Activity row ─────────────────────────────────────────────────────────────

const STATUS: Record<MeshRequest['status'], { label: string; variant: 'green' | 'red' | 'yellow' | 'blue'; icon: ReactNode }> = {
  pending: { label: 'queued', variant: 'yellow', icon: <Loader2 className="h-3 w-3" /> },
  running: { label: 'working', variant: 'blue', icon: <Loader2 className="h-3 w-3 animate-spin" /> },
  completed: { label: 'answered', variant: 'green', icon: <CheckCircle2 className="h-3 w-3" /> },
  failed: { label: 'failed', variant: 'red', icon: <XCircle className="h-3 w-3" /> },
}

function RequestRow({ request: r, name }: { request: MeshRequest; name: (id: string) => string }) {
  const [open, setOpen] = useState(false)
  const s = STATUS[r.status]
  return (
    <li className="px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {r.from === 'agent' ? <Bot className="h-3 w-3 text-zinc-500" /> : <User className="h-3 w-3 text-zinc-500" />}
            <span className="font-medium text-zinc-300">{shortName(name(r.fromProjectId))}</span>
            <ArrowRight className="h-3 w-3 text-zinc-600" />
            <span className="font-medium text-zinc-300">{shortName(name(r.toProjectId))}</span>
            <span className="text-zinc-600">· {formatRelative(r.createdAt)}</span>
          </div>
          <p className="mt-1.5 line-clamp-2 text-sm text-zinc-200">{r.content}</p>
        </div>
        <Badge variant={s.variant} className="shrink-0">{s.icon}{s.label}</Badge>
      </div>
      {r.response && (
        <div className="mt-2">
          <button
            onClick={() => setOpen((o) => !o)}
            className="flex items-center gap-1 font-mono text-[11px] text-zinc-500 transition-colors hover:text-green-400"
          >
            {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            {open ? 'hide response' : 'show response'}
          </button>
          {open && (
            <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border border-zinc-800 bg-zinc-950 p-3 font-mono text-xs leading-relaxed text-zinc-300">
              {r.response}
            </pre>
          )}
        </div>
      )}
    </li>
  )
}

// ── Small pieces ─────────────────────────────────────────────────────────────

function InlineStat({ label, value, tone, extra }: { label: string; value: number; tone?: string; extra?: ReactNode }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dd className={`text-sm font-bold tabular-nums ${tone ?? 'text-white'}`}>{value}</dd>
      <dt>{label}</dt>
      {extra}
    </div>
  )
}

function GettingStarted({ steps }: { steps: { done: boolean; title: string; body: string; action?: () => void }[] }) {
  const doneCount = steps.filter((s) => s.done).length
  const [open, setOpen] = useState(true)
  if (doneCount === steps.length) return null
  const current = steps.findIndex((s) => !s.done)
  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between font-mono text-[10px] uppercase tracking-[0.2em] text-zinc-500">
        Getting started
        <span className="flex items-center gap-1 normal-case tracking-normal">{doneCount}/{steps.length}{open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}</span>
      </button>
      {open && (
        <ol className="mt-3 space-y-3">
          {steps.map((s, i) => (
            <li key={s.title} className="flex gap-2.5">
              <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border font-mono text-[10px] ${
                s.done ? 'border-green-500/40 bg-green-500/15 text-green-400' : i === current ? 'border-zinc-500 text-zinc-200' : 'border-zinc-800 text-zinc-600'
              }`}>
                {s.done ? <Check className="h-3 w-3" /> : i + 1}
              </span>
              <div className="min-w-0">
                <p className={`text-xs font-medium ${s.done ? 'text-zinc-500 line-through decoration-zinc-700' : 'text-zinc-200'}`}>{s.title}</p>
                {i === current && <p className="mt-0.5 text-[11px] leading-snug text-zinc-500">{s.body}</p>}
                {i === current && s.action && (
                  <Button size="sm" variant="gradient" className="mt-2 h-7 px-2.5 text-xs" onClick={s.action}>
                    {i === 0 ? <><Cable className="h-3 w-3" /> Connect</> : <><Send className="h-3 w-3" /> Send one</>}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function RailTitle({ title, count }: { title: string; count: number }) {
  return (
    <div className="mb-2 flex items-center justify-between px-1 font-mono text-[10px] uppercase tracking-[0.2em] text-zinc-500">
      {title}
      <span className="tabular-nums text-zinc-600">{count}</span>
    </div>
  )
}

function ToolChip({ on, onClick, icon, label }: { on: boolean; onClick: () => void; icon: ReactNode; label: string }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={`flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-medium backdrop-blur transition-colors ${
        on ? 'border-green-500/40 bg-green-500/15 text-green-300' : 'border-zinc-800 bg-zinc-950/85 text-zinc-300 hover:border-zinc-700 hover:text-white'
      }`}
    >
      {icon}{label}
    </button>
  )
}

function TabButton({ on, onClick, icon, label }: { on: boolean; onClick: () => void; icon: ReactNode; label: string }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${on ? 'bg-zinc-800 text-white' : 'text-zinc-500 hover:text-zinc-200'}`}
    >
      {icon}{label}
    </button>
  )
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={onClick} aria-label={label} title={label} className="flex h-8 w-8 items-center justify-center text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white">
      {children}
    </button>
  )
}

function AgentUsage() {
  return (
    <section>
      <div className="mb-2 flex items-center gap-1.5 px-1 font-mono text-[10px] uppercase tracking-[0.2em] text-zinc-500">
        <Terminal className="h-3 w-3" /> From an agent
      </div>
      <pre className="overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-[10.5px] leading-relaxed text-green-400">
{`node agent/mesh.js peers
node agent/mesh.js ask backend \\
  "add /health" --wait`}
      </pre>
    </section>
  )
}

function EmptyMesh() {
  return (
    <div className="relative mx-auto max-w-3xl overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/50 px-6 py-16 text-center">
      <div className="bg-grid absolute inset-0 opacity-70" />
      <div className="absolute inset-0 bg-gradient-to-b from-green-500/5 via-transparent to-transparent" />
      <div className="relative">
        <svg viewBox="0 0 220 90" className="mx-auto mb-6 h-20 w-auto" aria-hidden>
          <path d="M60 45 Q110 12 160 45" fill="none" stroke="#7dd3fc" strokeWidth="2" className="mesh-flow" />
          <path d="M60 45 Q110 12 160 45" fill="none" stroke="#333a45" strokeWidth="1.5" opacity="0.6" />
          <rect x="18" y="26" width="42" height="42" rx="11" fill="#0f2a22" stroke="#34d399" strokeOpacity="0.75" strokeWidth="1.5" />
          <rect x="160" y="26" width="42" height="42" rx="11" fill="#16191f" stroke="#363c47" strokeWidth="1.5" />
          <text x="39" y="51" textAnchor="middle" fontSize="13" fontWeight="700" fill="#6ee7b7">FE</text>
          <text x="181" y="51" textAnchor="middle" fontSize="13" fontWeight="700" fill="#8a92a0">BE</text>
        </svg>
        <div className="mb-2 flex justify-center"><BeatPatternIcon className="h-4 w-4 text-green-500/70" /></div>
        <p className="text-2xl font-bold tracking-tight text-white">Your mesh needs two projects</p>
        <p className="mx-auto mt-2 max-w-md text-sm text-zinc-500">
          Create a second project — or start from a team template — then connect one to the other.
          Its agent can hand off work and get the answer back, without you copying anything between terminals.
        </p>
      </div>
    </div>
  )
}
