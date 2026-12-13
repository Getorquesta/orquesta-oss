'use client'

import { useEffect, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { ENGINES, getEngine, type EngineInfo } from '@/lib/engines'
import { Check, Monitor, Server, Laptop, AlertTriangle, Save, Shuffle, SquareTerminal } from 'lucide-react'
import { ENGINE_LOGO_PATHS } from './engineLogos'
import { TuningForkIcon } from '@/components/icons/orchestra'

export interface Machine {
  id: string
  name: string
  hostname: string | null
  os: string | null
  workingDir: string | null
  agentVersion: string | null
  engines: string[] | null
  online: boolean
  lastSeenAt: string | null
  connectedEver: boolean
}

export interface Runtime {
  engine: string
  engineModel: string | null
  engineCommand: string | null
  machineId: string | null
  machines: Machine[]
  promptCount: number
  role: string
}

const TINTS: Record<EngineInfo['tint'], string> = {
  orange: 'from-orange-500/25 to-orange-500/5 text-orange-300 ring-orange-500/30',
  sky: 'from-sky-500/25 to-sky-500/5 text-sky-300 ring-sky-500/30',
  violet: 'from-violet-500/25 to-violet-500/5 text-violet-300 ring-violet-500/30',
  emerald: 'from-emerald-500/25 to-emerald-500/5 text-emerald-300 ring-emerald-500/30',
  amber: 'from-amber-500/25 to-amber-500/5 text-amber-300 ring-amber-500/30',
  zinc: 'from-zinc-400/20 to-zinc-400/5 text-zinc-200 ring-zinc-500/30',
  rose: 'from-rose-500/25 to-rose-500/5 text-rose-300 ring-rose-500/30',
}

/** How each vendor mark is painted: its own brand colour on a quiet tile. */
const LOGO_STYLE: Record<string, { tile: string; fill: string }> = {
  claude: { tile: 'bg-[#D97757]/12 ring-[#D97757]/35', fill: '#D97757' },
  codex: { tile: 'bg-white/[0.06] ring-white/15', fill: '#F4F4F5' },
  gemini: { tile: 'bg-[#4285F4]/10 ring-[#8E75B2]/35', fill: 'url(#gemini)' },
  opencode: { tile: 'bg-white/[0.06] ring-white/15', fill: '#F4F4F5' },
  ollama: { tile: 'bg-white/[0.06] ring-white/15', fill: '#F4F4F5' },
}

export function EngineMark({ engine, size = 'md' }: { engine: EngineInfo; size?: 'sm' | 'md' }) {
  const gradientId = useId()
  const dims = size === 'sm' ? 'h-6 w-6 text-[9px] rounded-md' : 'h-10 w-10 text-xs rounded-xl'
  const glyph = size === 'sm' ? 'h-3.5 w-3.5' : 'h-5 w-5'
  const path = ENGINE_LOGO_PATHS[engine.id]
  const style = LOGO_STYLE[engine.id]
  if (path && style) {
    const fill = style.fill === 'url(#gemini)' ? `url(#${gradientId})` : style.fill
    return (
      <span title={`${engine.name} · ${engine.vendor}`} className={`inline-flex shrink-0 items-center justify-center ring-1 ring-inset ${dims} ${style.tile}`}>
        <svg viewBox="0 0 24 24" className={glyph} aria-hidden="true">
          {engine.id === 'gemini' && (
            <defs>
              <linearGradient id={gradientId} x1="0" y1="24" x2="24" y2="0" gradientUnits="userSpaceOnUse">
                <stop offset="0" stopColor="#4285F4" />
                <stop offset="0.55" stopColor="#9B72CB" />
                <stop offset="1" stopColor="#D96570" />
              </linearGradient>
            </defs>
          )}
          <path d={path} fill={fill} />
        </svg>
      </span>
    )
  }
  return (
    <span title={`${engine.name} · ${engine.vendor}`} className={`inline-flex shrink-0 items-center justify-center bg-gradient-to-br font-mono font-bold ring-1 ring-inset ${dims} ${TINTS[engine.tint]}`}>
      {engine.id === 'custom' ? <SquareTerminal className={glyph} /> : engine.mark}
    </span>
  )
}

/** The machine that will actually run prompts, given the current choice. */
export function effectiveMachine(r: Pick<Runtime, 'machineId' | 'machines'>): Machine | null {
  const online = r.machines.filter((m) => m.online)
  return online.find((m) => m.id === r.machineId) ?? online[0] ?? null
}

function machineIcon(m: Machine) {
  const os = (m.os || '').toLowerCase()
  if (os.includes('darwin') || os.includes('win')) return Laptop
  if (os.includes('linux')) return Server
  return Monitor
}

export function useRuntime(projectId: string, pollMs = 0) {
  const [runtime, setRuntime] = useState<Runtime | null>(null)
  const load = async () => {
    const res = await fetch(`/api/projects/${projectId}/runtime`)
    if (res.ok) setRuntime(await res.json())
  }
  useEffect(() => {
    load()
    if (!pollMs) return
    const t = setInterval(load, pollMs)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, pollMs])
  return { runtime, setRuntime, reload: load }
}

export function RuntimePanel({ projectId }: { projectId: string }) {
  const { toast } = useToast()
  const { runtime, setRuntime } = useRuntime(projectId, 5000)
  const [engine, setEngine] = useState<string | null>(null)
  const [model, setModel] = useState('')
  const [command, setCommand] = useState('')
  const [saving, setSaving] = useState(false)

  // Seed the form once, then let the user edit freely while presence polls.
  useEffect(() => {
    if (runtime && engine === null) {
      setEngine(runtime.engine)
      setModel(runtime.engineModel ?? '')
      setCommand(runtime.engineCommand ?? '')
    }
  }, [runtime, engine])

  if (!runtime || engine === null) {
    return <div className="h-64 animate-pulse rounded-xl border border-zinc-800 bg-zinc-900/40" />
  }

  const canEdit = ['owner', 'admin'].includes(runtime.role)
  const selected = getEngine(engine)
  const dirty = engine !== runtime.engine || (model || null) !== (runtime.engineModel || null) ||
    (engine === 'custom' && (command || null) !== (runtime.engineCommand || null))
  const target = effectiveMachine(runtime)

  const save = async (patch: Record<string, unknown>) => {
    setSaving(true)
    try {
      const res = await fetch(`/api/projects/${projectId}/runtime`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || 'Could not save')
      setRuntime(body)
      return true
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Could not save')
      return false
    } finally {
      setSaving(false)
    }
  }

  const saveEngine = async () => {
    if (await save({ engine, engineModel: model, engineCommand: engine === 'custom' ? command : undefined })) {
      toast('success', `${selected.name} will run this project’s next prompt`)
    }
  }

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-green-400/80">Runtime</p>
        <h2 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
          <TuningForkIcon className="h-5 w-5 text-green-400" /> Engine &amp; machine
        </h2>
        <p className="max-w-2xl text-sm text-zinc-400">
          Choose what runs this project&apos;s prompts and where. Any coding CLI or local model can be the engine;
          any machine running the agent can be the stage.
        </p>
      </div>

      {/* Current lineup */}
      <div className="elevated flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-zinc-800 bg-zinc-900/60 px-5 py-4">
        <div className="flex items-center gap-3">
          <EngineMark engine={getEngine(runtime.engine)} />
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">Engine</p>
            <p className="text-sm font-semibold text-white">
              {getEngine(runtime.engine).name}
              {runtime.engineModel && <span className="ml-1.5 font-mono text-xs font-normal text-zinc-400">{runtime.engineModel}</span>}
            </p>
          </div>
        </div>
        <span className="hidden text-zinc-700 sm:inline">on</span>
        <div className="flex items-center gap-3">
          <span className={`flex h-10 w-10 items-center justify-center rounded-xl ring-1 ring-inset ${target ? 'bg-green-500/10 text-green-300 ring-green-500/30' : 'bg-zinc-800 text-zinc-500 ring-zinc-700'}`}>
            <Monitor className="h-4 w-4" />
          </span>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">Machine</p>
            <p className="text-sm font-semibold text-white">{target ? target.hostname || target.name : 'No machine online'}</p>
          </div>
        </div>
        {target && target.engines && !target.engines.includes(runtime.engine) && (
          <p className="flex w-full items-center gap-1.5 text-xs text-amber-300/90">
            <AlertTriangle className="h-3.5 w-3.5" />
            {getEngine(runtime.engine).name} was not found on {target.hostname || target.name}. Install it there:
            <code className="font-mono text-amber-200">{getEngine(runtime.engine).install}</code>
          </p>
        )}
      </div>

      {/* Engines */}
      <section className="space-y-3">
        <div className="flex items-end justify-between">
          <h3 className="text-sm font-semibold text-white">Engine</h3>
          <p className="text-[11px] text-zinc-500">Badges show which machines have it installed.</p>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {ENGINES.map((e) => {
            const on = engine === e.id
            const hosts = runtime.machines.filter((m) => m.engines?.includes(e.id))
            return (
              <button
                key={e.id}
                type="button"
                disabled={!canEdit}
                onClick={() => setEngine(e.id)}
                aria-pressed={on}
                className={`group relative flex items-start gap-3 rounded-xl border p-4 text-left transition-all disabled:cursor-default ${
                  on
                    ? 'border-green-500/40 bg-green-500/[0.06] shadow-[0_0_0_1px_rgba(52,211,153,0.15)]'
                    : 'border-zinc-800 bg-zinc-900/40 hover:border-zinc-700 hover:bg-zinc-900/70'
                }`}
              >
                <EngineMark engine={e} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-white">{e.name}</span>
                    {e.kind === 'chat' && <span className="rounded bg-zinc-800 px-1.5 py-px font-mono text-[9px] uppercase tracking-wider text-zinc-400">chat only</span>}
                  </span>
                  <span className="block text-[11px] text-zinc-500">{e.vendor}</span>
                  <span className="mt-1.5 block text-xs leading-relaxed text-zinc-400">{e.summary}</span>
                  {hosts.length > 0 ? (
                    <span className="mt-2 flex flex-wrap gap-1">
                      {hosts.map((h) => (
                        <span key={h.id} className="inline-flex items-center gap-1 rounded-full bg-green-500/10 px-2 py-0.5 text-[10px] text-green-300 ring-1 ring-inset ring-green-500/20">
                          <Check className="h-2.5 w-2.5" /> {h.hostname || h.name}
                        </span>
                      ))}
                    </span>
                  ) : runtime.machines.some((m) => m.engines) ? (
                    <span className="mt-2 block text-[10px] text-zinc-600">Not on any connected machine yet</span>
                  ) : null}
                </span>
                {on && (
                  <span className="absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full bg-green-500 text-zinc-950">
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {/* Engine options */}
        <div className="grid gap-3 rounded-xl border border-zinc-800 bg-zinc-950/50 p-4 md:grid-cols-[1fr_auto] md:items-end">
          <div className="grid gap-3 md:grid-cols-2">
            {selected.modelHint && (
              <label className="block">
                <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">Model {selected.id !== 'ollama' && <span className="normal-case text-zinc-600">(optional)</span>}</span>
                <input
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  disabled={!canEdit}
                  placeholder={selected.modelHint}
                  className="mt-1 h-9 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 font-mono text-xs text-white outline-none placeholder:text-zinc-600 focus:border-green-500/60 focus:ring-2 focus:ring-green-500/20"
                />
              </label>
            )}
            {selected.id === 'custom' && (
              <label className="block md:col-span-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">Command — <span className="normal-case">{'{prompt}'} is replaced by the prompt, no shell involved</span></span>
                <input
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  disabled={!canEdit}
                  placeholder={'my-agent --non-interactive "{prompt}"'}
                  className="mt-1 h-9 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 font-mono text-xs text-white outline-none placeholder:text-zinc-600 focus:border-green-500/60 focus:ring-2 focus:ring-green-500/20"
                />
                <span className="mt-1 block text-[11px] text-zinc-500">
                  Machines only run custom commands when their agent was started with <code className="font-mono text-zinc-300">--allow-custom-engine</code>.
                </span>
              </label>
            )}
            {!selected.modelHint && selected.id !== 'custom' && <span />}
            <p className="self-end text-[11px] text-zinc-500 md:col-span-2">
              Install on a machine: <code className="font-mono text-zinc-300">{selected.install}</code>
            </p>
          </div>
          {canEdit && (
            <Button variant="gradient" onClick={saveEngine} loading={saving} disabled={!dirty}>
              <Save className="h-4 w-4" /> {dirty ? 'Use this engine' : 'Saved'}
            </Button>
          )}
        </div>
      </section>

      {/* Machines */}
      <section className="space-y-3">
        <div className="flex items-end justify-between">
          <h3 className="text-sm font-semibold text-white">Machine</h3>
          <p className="text-[11px] text-zinc-500">Every agent token is a machine. Prompts run on exactly one.</p>
        </div>

        {runtime.machines.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800 px-6 py-10 text-center">
            <Monitor className="mx-auto h-6 w-6 text-zinc-600" />
            <p className="mt-2 text-sm font-medium text-white">No machines yet</p>
            <p className="mt-1 text-xs text-zinc-500">Create an agent token in the Tokens tab and start the agent on any computer.</p>
          </div>
        ) : (
          <ul className="grid gap-2.5 md:grid-cols-2">
            <li>
              <button
                type="button"
                disabled={!canEdit || saving}
                onClick={() => save({ machineId: null })}
                className={`flex h-full w-full items-center gap-3 rounded-xl border p-4 text-left transition-all ${
                  runtime.machineId === null ? 'border-green-500/40 bg-green-500/[0.06]' : 'border-zinc-800 bg-zinc-900/40 hover:border-zinc-700'
                }`}
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-800 text-zinc-300"><Shuffle className="h-4 w-4" /></span>
                <span className="flex-1">
                  <span className="block text-sm font-semibold text-white">Any online machine</span>
                  <span className="block text-xs text-zinc-500">The first connected agent takes the prompt.</span>
                </span>
                {runtime.machineId === null && <Check className="h-4 w-4 text-green-400" />}
              </button>
            </li>
            {runtime.machines.map((m) => {
              const Icon = machineIcon(m)
              const on = runtime.machineId === m.id
              const hasEngine = m.engines?.includes(selected.id)
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    disabled={!canEdit || saving}
                    onClick={() => save({ machineId: m.id })}
                    className={`flex h-full w-full items-start gap-3 rounded-xl border p-4 text-left transition-all ${
                      on ? 'border-green-500/40 bg-green-500/[0.06]' : 'border-zinc-800 bg-zinc-900/40 hover:border-zinc-700'
                    }`}
                  >
                    <span className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${m.online ? 'bg-green-500/10 text-green-300' : 'bg-zinc-800 text-zinc-500'}`}>
                      <Icon className="h-4 w-4" />
                      <span className={`absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-zinc-900 ${m.online ? 'bg-green-500' : 'bg-zinc-600'}`} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-white">{m.hostname || m.name}</span>
                        <span className={`text-[10px] ${m.online ? 'text-green-400' : 'text-zinc-500'}`}>{m.online ? 'online' : m.connectedEver ? 'offline' : 'never connected'}</span>
                      </span>
                      <span className="block truncate font-mono text-[11px] text-zinc-500">
                        {[m.os, m.workingDir].filter(Boolean).join(' · ') || m.name}
                      </span>
                      {m.engines && (
                        <span className="mt-2 flex flex-wrap gap-1">
                          {m.engines.length === 0 && <span className="text-[10px] text-amber-300/80">No engines installed</span>}
                          {m.engines.map((id) => (
                            <span key={id} title={getEngine(id).name} className={id === selected.id ? '' : 'opacity-50'}>
                              <EngineMark engine={getEngine(id)} size="sm" />
                            </span>
                          ))}
                        </span>
                      )}
                      {m.online && m.engines && !hasEngine && (
                        <span className="mt-1.5 block text-[10px] text-amber-300/80">Missing {selected.name}</span>
                      )}
                    </span>
                    {on && <Check className="h-4 w-4 shrink-0 text-green-400" />}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
