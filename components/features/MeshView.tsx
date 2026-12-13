'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/components/ui/toast'
import { formatRelative } from '@/lib/utils'
import {
  ArrowRight, Link2, Send, Trash2, RefreshCw, Terminal, Radio,
  CheckCircle2, XCircle, Loader2, Bot, User, ChevronDown, ChevronUp, ShieldCheck,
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

const W = 640
const H = 420
const NODE_R = 30

export function MeshView() {
  const { toast } = useToast()
  const [data, setData] = useState<MeshData | null>(null)
  const [loading, setLoading] = useState(true)
  const [focus, setFocus] = useState<string | null>(null) // project id
  const [hoverLink, setHoverLink] = useState<string | null>(null)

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

  const byId = useMemo(() => new Map((data?.projects ?? []).map((p) => [p.id, p])), [data])
  const name = (id: string) => byId.get(id)?.name ?? 'Unknown project'

  const runningLinks = useMemo(() => {
    const s = new Set<string>()
    for (const r of data?.requests ?? []) {
      if (r.status === 'running' || r.status === 'pending') s.add(`${r.fromProjectId}>${r.toProjectId}`)
    }
    return s
  }, [data])

  const removeLink = async (link: MeshLink) => {
    if (!confirm(`Stop "${name(link.fromProjectId)}" from asking "${name(link.toProjectId)}"?`)) return
    const res = await fetch(`/api/mesh/links/${link.id}`, { method: 'DELETE' })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) toast('error', body.error || 'Could not remove the link')
    else toast('success', 'Link removed')
    load()
  }

  const projects = data?.projects ?? []
  const links = data?.links ?? []
  const requests = data?.requests ?? []
  const visibleRequests = focus
    ? requests.filter((r) => r.fromProjectId === focus || r.toProjectId === focus)
    : requests
  const completed = requests.filter((r) => r.status === 'completed').length

  return (
    <div className="space-y-6 animate-rise">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-green-400/80">Network</p>
          <h1 className="text-4xl font-bold tracking-tight text-white">Agent Mesh</h1>
          <p className="max-w-xl text-sm text-zinc-400">
            Let the agents of one project hand work to another. Every link is explicit, one-way, and
            approved by the project that does the work.
          </p>
        </div>
        <Button variant="outline" onClick={load}>
          <RefreshCw className="h-4 w-4" /> Refresh
        </Button>
      </div>

      {loading ? (
        <div className="grid gap-4 lg:grid-cols-5">
          <div className="h-[440px] animate-pulse rounded-xl border border-zinc-800/60 bg-zinc-900/40 lg:col-span-3" />
          <div className="h-[440px] animate-pulse rounded-xl border border-zinc-800/60 bg-zinc-900/40 lg:col-span-2" />
        </div>
      ) : projects.length < 2 ? (
        <EmptyMesh />
      ) : (
        <>
          {/* Stats */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Projects" value={projects.length} />
            <Stat label="Online" value={projects.filter((p) => p.online).length} accent />
            <Stat label="Links" value={links.length} />
            <Stat label="Answered" value={completed} />
          </div>

          <div className="grid gap-4 lg:grid-cols-5">
            {/* Graph */}
            <Card className="relative overflow-hidden lg:col-span-3">
              <div className="bg-grid pointer-events-none absolute inset-0 opacity-60" />
              <div className="relative flex items-center justify-between px-5 pt-4">
                <div className="flex items-center gap-2">
                  <BeatPatternIcon className="h-3.5 w-3.5 text-green-500/80" />
                  <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-500">Topology</p>
                </div>
                <div className="flex items-center gap-3 font-mono text-[10px] text-zinc-500">
                  <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-green-400" /> agent online</span>
                  <span className="flex items-center gap-1.5"><span className="h-px w-4 bg-green-400" /> request in flight</span>
                </div>
              </div>
              <MeshGraph
                projects={projects}
                links={links}
                running={runningLinks}
                focus={focus}
                hoverLink={hoverLink}
                onFocus={(id) => setFocus((f) => (f === id ? null : id))}
                onHoverLink={setHoverLink}
              />
              {focus && (
                <div className="relative flex items-center justify-between border-t border-zinc-800 px-5 py-2.5 text-xs">
                  <span className="text-zinc-400">
                    Showing traffic for <span className="font-semibold text-white">{name(focus)}</span>
                  </span>
                  <button onClick={() => setFocus(null)} className="font-mono text-[11px] text-green-400 hover:text-green-300">
                    clear
                  </button>
                </div>
              )}
            </Card>

            {/* Controls */}
            <div className="space-y-4 lg:col-span-2">
              <LinkComposer projects={projects} links={links} onDone={load} />
              <RequestComposer projects={projects} links={links} onDone={load} />
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-5">
            {/* Activity */}
            <Card className="lg:col-span-3">
              <CardContent className="p-0">
                <SectionTitle icon={<Radio className="h-3.5 w-3.5" />} title="Activity" count={visibleRequests.length} />
                {visibleRequests.length === 0 ? (
                  <p className="px-5 pb-6 pt-2 text-sm text-zinc-500">
                    No requests yet. Send one from the panel above, or let an agent run{' '}
                    <code className="font-mono text-xs text-green-400">mesh ask</code>.
                  </p>
                ) : (
                  <ul className="divide-y divide-zinc-800/80">
                    {visibleRequests.map((r) => (
                      <RequestRow key={r.id} request={r} name={name} />
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            {/* Links + agent usage */}
            <div className="space-y-4 lg:col-span-2">
              <Card>
                <CardContent className="p-0">
                  <SectionTitle icon={<Link2 className="h-3.5 w-3.5" />} title="Links" count={links.length} />
                  {links.length === 0 ? (
                    <p className="px-5 pb-5 pt-1 text-sm text-zinc-500">No links yet. Allow one above.</p>
                  ) : (
                    <ul className="space-y-1 px-2 pb-2">
                      {links.map((l) => {
                        const canRemove = byId.get(l.fromProjectId)?.canManage || byId.get(l.toProjectId)?.canManage
                        return (
                          <li
                            key={l.id}
                            onMouseEnter={() => setHoverLink(l.id)}
                            onMouseLeave={() => setHoverLink(null)}
                            className={`group flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 transition-colors ${
                              hoverLink === l.id ? 'bg-green-500/8' : 'hover:bg-zinc-800/50'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-sm">
                                <span className="truncate font-medium text-zinc-200">{name(l.fromProjectId)}</span>
                                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-green-500/80" />
                                <span className="truncate font-medium text-zinc-200">{name(l.toProjectId)}</span>
                              </div>
                              <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                                {l.note ? `${l.note} · ` : ''}allowed by {l.createdBy} · {formatRelative(l.createdAt)}
                              </p>
                            </div>
                            {canRemove && (
                              <button
                                onClick={() => removeLink(l)}
                                aria-label="Remove link"
                                className="rounded-md p-1.5 text-zinc-600 opacity-0 transition-all hover:bg-red-500/10 hover:text-red-400 focus:opacity-100 group-hover:opacity-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </CardContent>
              </Card>
              <AgentUsage />
            </div>
          </div>
        </>
      )}
    </div>
  )
}

// ── Graph ────────────────────────────────────────────────────────────────────

function layout(n: number) {
  const cx = W / 2
  const cy = H / 2 + 6
  if (n === 1) return [{ x: cx, y: cy }]
  // Use the whole canvas: small meshes read better spread out than huddled.
  const rx = n === 2 ? W / 2 - 150 : W / 2 - 90
  const ry = n === 2 ? 0 : H / 2 - 72
  return Array.from({ length: n }, (_, i) => {
    const a = (n === 2 ? Math.PI : -Math.PI / 2) + (i / n) * Math.PI * 2
    return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) }
  })
}

function edgePath(a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  // Bow every edge to its right, so A→B and B→A never overlap.
  const bend = Math.min(48, len * 0.18)
  const mx = (a.x + b.x) / 2 - uy * bend
  const my = (a.y + b.y) / 2 + ux * bend
  const s = { x: a.x + ux * (NODE_R + 4), y: a.y + uy * (NODE_R + 4) }
  const e = { x: b.x - ux * (NODE_R + 9), y: b.y - uy * (NODE_R + 9) }
  return `M ${s.x} ${s.y} Q ${mx} ${my} ${e.x} ${e.y}`
}

function initials(name: string) {
  const parts = name.trim().split(/[\s\-_]+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? parts[0]?.[1] ?? '')).toUpperCase()
}

function MeshGraph({
  projects, links, running, focus, hoverLink, onFocus, onHoverLink,
}: {
  projects: MeshProject[]
  links: MeshLink[]
  running: Set<string>
  focus: string | null
  hoverLink: string | null
  onFocus: (id: string) => void
  onHoverLink: (id: string | null) => void
}) {
  const pos = useMemo(() => {
    const pts = layout(projects.length)
    return new Map(projects.map((p, i) => [p.id, pts[i]]))
  }, [projects])

  const touches = (l: MeshLink) => !focus || l.fromProjectId === focus || l.toProjectId === focus

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="relative block h-auto w-full select-none" role="img" aria-label="Agent mesh topology">
      <defs>
        <marker id="mesh-arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill="#3a414d" />
        </marker>
        <marker id="mesh-arrow-on" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill="#34d399" />
        </marker>
        <radialGradient id="mesh-node-on" cx="50%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#123a2e" />
          <stop offset="100%" stopColor="#0c1813" />
        </radialGradient>
        <radialGradient id="mesh-node-off" cx="50%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#232831" />
          <stop offset="100%" stopColor="#14171d" />
        </radialGradient>
        <filter id="mesh-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="6" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>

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
            opacity={touches(l) ? 1 : 0.15}
            className="transition-opacity duration-300"
            onMouseEnter={() => onHoverLink(l.id)}
            onMouseLeave={() => onHoverLink(null)}
          >
            {/* wide invisible hit target */}
            <path d={d} stroke="transparent" strokeWidth={14} fill="none" />
            <path
              d={d}
              fill="none"
              stroke={lit ? '#34d399' : '#3a414d'}
              strokeWidth={lit ? 2 : 1.5}
              markerEnd={`url(#${lit ? 'mesh-arrow-on' : 'mesh-arrow'})`}
              className="transition-colors duration-200"
            />
            {live && (
              <path d={d} fill="none" stroke="#a7f3d0" strokeWidth={2.5} strokeLinecap="round" className="mesh-flow" filter="url(#mesh-glow)" />
            )}
          </g>
        )
      })}

      {/* Nodes */}
      {projects.map((p) => {
        const c = pos.get(p.id)!
        const dim = focus && focus !== p.id && !links.some(
          (l) => (l.fromProjectId === focus && l.toProjectId === p.id) || (l.toProjectId === focus && l.fromProjectId === p.id)
        )
        const selected = focus === p.id
        return (
          <g
            key={p.id}
            transform={`translate(${c.x} ${c.y})`}
            opacity={dim ? 0.3 : 1}
            className="cursor-pointer transition-opacity duration-300"
            onClick={() => onFocus(p.id)}
            role="button"
            aria-label={`${p.name}, agent ${p.online ? 'online' : 'offline'}`}
          >
            <title>{p.name}{p.description ? ` — ${p.description}` : ''}</title>
            {p.online && <circle r={NODE_R + 8} fill="#14c48a" opacity={0.12} className="mesh-pulse" />}
            <circle
              r={NODE_R}
              fill={`url(#${p.online ? 'mesh-node-on' : 'mesh-node-off'})`}
              stroke={selected ? '#6ee7b7' : p.online ? 'rgba(52,211,153,0.55)' : '#333a45'}
              strokeWidth={selected ? 2.5 : 1.5}
            />
            <text
              textAnchor="middle"
              dominantBaseline="central"
              className="font-mono"
              fontSize={13}
              fontWeight={700}
              fill={p.online ? '#a7f3d0' : '#969eae'}
            >
              {initials(p.name)}
            </text>
            <circle cx={NODE_R * 0.72} cy={-NODE_R * 0.72} r={4.5} fill={p.online ? '#34d399' : '#545c69'} stroke="#0a0c10" strokeWidth={2} />
            <text y={NODE_R + 18} textAnchor="middle" fontSize={12} fontWeight={600} fill={selected ? '#ffffff' : '#cfd4de'}>
              {p.name.length > 18 ? `${p.name.slice(0, 17)}…` : p.name}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

// ── Composers ────────────────────────────────────────────────────────────────

const selectCls =
  'h-9 w-full min-w-0 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-sm text-zinc-200 outline-none transition-colors focus:border-green-500/60 focus:ring-2 focus:ring-green-500/20'

function ProjectSelect({ value, onChange, options, placeholder }: {
  value: string
  onChange: (v: string) => void
  options: MeshProject[]
  placeholder: string
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={selectCls}>
      <option value="">{placeholder}</option>
      {options.map((p) => (
        <option key={p.id} value={p.id}>{p.name}</option>
      ))}
    </select>
  )
}

function LinkComposer({ projects, links, onDone }: { projects: MeshProject[]; links: MeshLink[]; onDone: () => void }) {
  const { toast } = useToast()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const manageable = projects.filter((p) => p.canManage)
  const exists = links.some((l) => l.fromProjectId === from && l.toProjectId === to)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const res = await fetch('/api/mesh/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromProjectId: from, toProjectId: to, note }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || 'Could not create the link')
      toast('success', 'Link allowed')
      setNote('')
      onDone()
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Could not create the link')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="card-glow">
      <CardContent className="p-5">
        <div className="mb-3 flex items-center gap-2">
          <ShieldCheck className="h-3.5 w-3.5 text-green-500/80" />
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-500">Allow a link</p>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <ProjectSelect value={from} onChange={setFrom} options={projects.filter((p) => p.id !== to)} placeholder="Who asks…" />
            <ArrowRight className="h-4 w-4 text-zinc-500" />
            <ProjectSelect value={to} onChange={setTo} options={manageable.filter((p) => p.id !== from)} placeholder="…who works" />
          </div>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Why? (optional) — e.g. frontend asks backend for API changes"
            maxLength={280}
            className={selectCls}
          />
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] leading-snug text-zinc-500">
              {manageable.length === 0
                ? 'You need to be an owner or admin of the project that does the work.'
                : exists
                  ? 'This link already exists.'
                  : 'Only projects you administer can be on the receiving end.'}
            </p>
            <Button type="submit" size="sm" variant="gradient" loading={busy} disabled={!from || !to || exists}>
              <Link2 className="h-3.5 w-3.5" /> Allow
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

function RequestComposer({ projects, links, onDone }: { projects: MeshProject[]; links: MeshLink[]; onDone: () => void }) {
  const { toast } = useToast()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [content, setContent] = useState('')
  const [busy, setBusy] = useState(false)

  const senders = projects.filter((p) => links.some((l) => l.fromProjectId === p.id))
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

  return (
    <Card>
      <CardContent className="p-5">
        <div className="mb-3 flex items-center gap-2">
          <Send className="h-3.5 w-3.5 text-green-500/80" />
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-500">Send a request</p>
        </div>
        {senders.length === 0 ? (
          <p className="text-sm text-zinc-500">Allow a link first — requests travel only over links.</p>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <ProjectSelect value={from} onChange={setFrom} options={senders} placeholder="From…" />
              <ArrowRight className="h-4 w-4 text-zinc-500" />
              <ProjectSelect value={to} onChange={setTo} options={targets} placeholder={from ? 'To…' : 'Pick a sender'} />
            </div>
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={3}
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
        )}
      </CardContent>
    </Card>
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
  const hasResponse = !!r.response
  return (
    <li className="px-5 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="flex items-center gap-1 text-zinc-500">
              {r.from === 'agent' ? <Bot className="h-3 w-3" /> : <User className="h-3 w-3" />}
            </span>
            <span className="font-medium text-zinc-300">{name(r.fromProjectId)}</span>
            <ArrowRight className="h-3 w-3 text-zinc-600" />
            <span className="font-medium text-zinc-300">{name(r.toProjectId)}</span>
            <span className="text-zinc-600">·</span>
            <span className="text-zinc-500">{formatRelative(r.createdAt)}</span>
          </div>
          <p className="mt-1.5 line-clamp-2 text-sm text-zinc-200">{r.content}</p>
        </div>
        <Badge variant={s.variant} className="shrink-0">{s.icon}{s.label}</Badge>
      </div>
      {hasResponse && (
        <div className="mt-2.5">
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

function SectionTitle({ icon, title, count }: { icon: ReactNode; title: string; count: number }) {
  return (
    <div className="flex items-center justify-between px-5 pb-2 pt-4">
      <div className="flex items-center gap-2 text-green-500/80">
        {icon}
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-500">{title}</p>
      </div>
      <span className="font-mono text-[11px] tabular-nums text-zinc-600">{count}</span>
    </div>
  )
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className={`rounded-xl border bg-zinc-900/50 p-4 ${accent && value > 0 ? 'border-green-500/25' : 'border-zinc-800'}`}>
      <p className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">{label}</p>
      <p className={`mt-1 font-mono text-2xl font-bold tabular-nums ${accent && value > 0 ? 'text-green-400' : 'text-white'}`}>{value}</p>
    </div>
  )
}

function AgentUsage() {
  return (
    <Card>
      <CardContent className="p-5">
        <div className="mb-2.5 flex items-center gap-2">
          <Terminal className="h-3.5 w-3.5 text-green-500/80" />
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-500">From an agent</p>
        </div>
        <p className="mb-2.5 text-xs text-zinc-400">
          Any agent can use the mesh from its shell — tell Claude Code it can run these:
        </p>
        <pre className="overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-green-400">
{`node agent/mesh.js peers
node agent/mesh.js ask backend "add /health" --wait`}
        </pre>
      </CardContent>
    </Card>
  )
}

function EmptyMesh() {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/50 px-6 py-16 text-center">
      <div className="bg-grid absolute inset-0 opacity-70" />
      <div className="absolute inset-0 bg-gradient-to-b from-green-500/5 via-transparent to-transparent" />
      <div className="relative">
        <svg viewBox="0 0 220 90" className="mx-auto mb-6 h-20 w-auto" aria-hidden>
          <path d="M48 45 Q110 10 172 45" fill="none" stroke="#34d399" strokeWidth="2" className="mesh-flow" />
          <path d="M48 45 Q110 10 172 45" fill="none" stroke="#333a45" strokeWidth="1.5" opacity="0.6" />
          <circle cx="40" cy="48" r="20" fill="#0c1813" stroke="rgba(52,211,153,0.55)" strokeWidth="1.5" />
          <circle cx="180" cy="48" r="20" fill="#14171d" stroke="#333a45" strokeWidth="1.5" />
          <text x="40" y="52" textAnchor="middle" fontSize="11" fontWeight="700" fill="#a7f3d0" className="font-mono">FE</text>
          <text x="180" y="52" textAnchor="middle" fontSize="11" fontWeight="700" fill="#969eae" className="font-mono">BE</text>
        </svg>
        <p className="text-2xl font-bold tracking-tight text-white">Your mesh needs two projects</p>
        <p className="mx-auto mt-2 max-w-md text-sm text-zinc-500">
          Create a second project — say, a frontend and a backend — then allow one to ask the other.
          Its agent can then hand off work and get the answer back, without you copying anything between terminals.
        </p>
      </div>
    </div>
  )
}
