'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { getEngine } from '@/lib/engines'
import { Check, Copy, Plus, ArrowRight, AlertTriangle, Loader2 } from 'lucide-react'
import { EngineMark, effectiveMachine, useRuntime } from './RuntimePanel'

/** The command that starts the reference agent on a machine. */
export function agentCommand(appUrl: string, token: string) {
  return `ORQUESTA_URL=${appUrl} node agent/index.js --token ${token}`
}

function CopyLine({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="group relative">
      {label && <p className="mb-1 font-mono text-[10px] uppercase tracking-wider text-zinc-500">{label}</p>}
      <code className="block overflow-x-auto whitespace-nowrap rounded-lg border border-zinc-800 bg-zinc-950 py-2.5 pl-3 pr-10 font-mono text-xs text-zinc-200">
        {value}
      </code>
      <button
        type="button"
        aria-label="Copy"
        onClick={async () => {
          await navigator.clipboard.writeText(value)
          setCopied(true)
          setTimeout(() => setCopied(false), 1800)
        }}
        className="absolute bottom-1.5 right-1.5 rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-white"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-green-400" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </div>
  )
}

type StepState = 'done' | 'current' | 'todo'

function Step({ n, state, title, last, children }: { n: number; state: StepState; title: string; last?: boolean; children?: React.ReactNode }) {
  return (
    <li className="relative flex gap-4 pb-6 last:pb-0">
      {!last && <span className={`absolute left-[13px] top-8 h-[calc(100%-2rem)] w-px ${state === 'done' ? 'bg-green-500/50' : 'bg-zinc-800'}`} />}
      <span
        className={`relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ring-1 ring-inset transition-colors ${
          state === 'done'
            ? 'bg-green-500 text-zinc-950 ring-green-400'
            : state === 'current'
              ? 'bg-green-500/15 text-green-300 ring-green-500/50'
              : 'bg-zinc-900 text-zinc-500 ring-zinc-700'
        }`}
      >
        {state === 'done' ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : n}
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className={`text-sm font-semibold ${state === 'todo' ? 'text-zinc-500' : 'text-white'}`}>{title}</p>
        {state === 'current' && children && <div className="mt-3 space-y-3">{children}</div>}
      </div>
    </li>
  )
}

/**
 * A checklist shown on top of the Prompts tab until the project can run:
 * a machine is connected, it has the engine, and a first prompt was sent.
 */
export function ProjectSetup({
  projectId,
  appUrl,
  onOpenRuntime,
}: {
  projectId: string
  appUrl: string
  onOpenRuntime: () => void
}) {
  const { runtime, reload } = useRuntime(projectId, 4000)
  const [rawToken, setRawToken] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    setDismissed(sessionStorage.getItem(`setup-dismissed:${projectId}`) === '1')
  }, [projectId])

  if (!runtime || dismissed) return null

  const target = effectiveMachine(runtime)
  const engine = getEngine(runtime.engine)
  const machineReady = !!target
  // Old agents do not report engines; trust them rather than block.
  const engineReady = machineReady && (!target!.engines || target!.engines.includes(engine.id))
  const prompted = runtime.promptCount > 0
  if (machineReady && engineReady && prompted) return null

  const canEdit = ['owner', 'admin'].includes(runtime.role)
  const step: 1 | 2 | 3 = !machineReady ? 1 : !engineReady ? 2 : 3
  const stateOf = (n: number): StepState => (n < step ? 'done' : n === step ? 'current' : 'todo')
  const known = runtime.machines.filter((m) => m.connectedEver)

  const switchEngine = async (id: string) => {
    setError(null)
    const res = await fetch(`/api/projects/${projectId}/runtime`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ engine: id, engineModel: null }),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      setError(data.error || 'Could not switch engine')
    }
    reload()
  }
  // Engines this machine already has that work without extra settings.
  const ready = (target?.engines ?? []).map(getEngine).filter((e) => e.kind === 'agent')

  const createToken = async () => {
    setCreating(true)
    setError(null)
    try {
      const res = await fetch(`/api/projects/${projectId}/agent-tokens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: `Machine ${runtime.machines.length + 1}` }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not create a token')
      setRawToken(data.token.rawToken)
      reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create a token')
    } finally {
      setCreating(false)
    }
  }

  return (
    <section className="card-glow animate-rise overflow-hidden rounded-2xl border border-green-500/20 bg-gradient-to-br from-green-500/[0.07] via-zinc-900/70 to-zinc-900/70">
      <div className="flex items-start justify-between gap-4 border-b border-white/5 px-6 py-5">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-green-400/80">Set up · step {step} of 3</p>
          <h2 className="mt-1 text-lg font-bold text-white">Get this project playing</h2>
          <p className="mt-0.5 text-sm text-zinc-400">Connect a machine, pick the engine that runs on it, then send your first prompt.</p>
        </div>
        <button
          type="button"
          onClick={() => {
            sessionStorage.setItem(`setup-dismissed:${projectId}`, '1')
            setDismissed(true)
          }}
          className="shrink-0 rounded-md px-2 py-1 text-xs text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-300"
        >
          Hide
        </button>
      </div>

      <ol className="px-6 py-5">
        <Step n={1} state={stateOf(1)} title={machineReady ? `Machine connected — ${target!.hostname || target!.name}` : 'Connect a machine'}>
          <p className="text-sm text-zinc-400">
            Any computer can run this project: your laptop, a server, a VM. On it, clone this repo, run{' '}
            <code className="font-mono text-xs text-zinc-200">npm install</code> once, then start the agent.
          </p>
          {rawToken ? (
            <>
              <CopyLine label="Run on the machine" value={agentCommand(appUrl, rawToken)} />
              <p className="flex items-center gap-1.5 text-xs text-amber-300/90">
                <AlertTriangle className="h-3.5 w-3.5" /> The token is only shown now. This page moves on by itself once the machine connects.
              </p>
              <p className="flex items-center gap-2 text-xs text-zinc-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-green-400" /> Waiting for the machine…
              </p>
            </>
          ) : known.length > 0 ? (
            <div className="space-y-2">
              <p className="text-sm text-zinc-400">
                {known.map((m) => m.hostname || m.name).join(', ')} {known.length === 1 ? 'has' : 'have'} connected before but{' '}
                {known.length === 1 ? 'is' : 'are'} offline. Start the agent there again, or add another machine.
              </p>
              {canEdit && (
                <Button size="sm" variant="outline" onClick={createToken} loading={creating}>
                  <Plus className="h-4 w-4" /> Add a machine
                </Button>
              )}
            </div>
          ) : canEdit ? (
            <Button size="sm" variant="gradient" onClick={createToken} loading={creating}>
              <Plus className="h-4 w-4" /> Create a machine token
            </Button>
          ) : (
            <p className="text-sm text-zinc-500">Ask a project owner to connect a machine.</p>
          )}
          {error && <p className="text-xs text-red-400">{error}</p>}
        </Step>

        <Step n={2} state={stateOf(2)} title={engineReady ? `Engine ready — ${engine.name}` : `Install ${engine.name} or pick another engine`}>
          <div className="flex items-start gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
            <EngineMark engine={engine} />
            <div className="min-w-0 flex-1 text-sm">
              <p className="text-zinc-300">
                {target?.hostname || target?.name} has{' '}
                {target?.engines?.length ? target.engines.map((id) => getEngine(id).name).join(', ') : 'no engines'} — not {engine.name}.
              </p>
              <CopyLine label={`Install ${engine.name} there`} value={engine.install} />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && ready.map((e) => (
              <Button key={e.id} size="sm" variant="gradient" onClick={() => switchEngine(e.id)}>
                Use {e.name}
              </Button>
            ))}
            <Button size="sm" variant="outline" onClick={onOpenRuntime}>
              {ready.length ? 'More options' : 'Choose another engine'} <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
          {error && <p className="text-xs text-red-400">{error}</p>}
        </Step>

        <Step n={3} last state={stateOf(3)} title="Send the first prompt">
          <p className="text-sm text-zinc-400">
            Write it below. It runs with {engine.name}
            {runtime.engineModel ? ` (${runtime.engineModel})` : ''} on {target?.hostname || target?.name}, and you can follow it live here.
          </p>
        </Step>
      </ol>
    </section>
  )
}
