import { db } from '@/lib/db'
import { getEngine } from '@/lib/engines'

// Hand a prompt to exactly one agent.
//
// A project can have several agents connected (a laptop, a server, a CI box).
// Emitting `execute` to the whole project room would run the prompt on every
// one of them, so instead we pick one: the project's chosen machine when it is
// online, otherwise the first agent that is. The payload carries the project's
// engine, so the agent knows which CLI to launch.

export interface EnginePayload {
  id: string
  model: string | null
  command: string | null
}

/** Agent token ids with a live socket in the project room. */
export async function onlineAgentIds(projectId: string): Promise<string[]> {
  const io = global.socketIO
  if (!io) return []
  try {
    const sockets = await io.in(`project-${projectId}`).fetchSockets()
    const ids = sockets.filter((s) => s.data?.isAgent && s.data?.agentTokenId).map((s) => s.data.agentTokenId as string)
    return [...new Set(ids)]
  } catch {
    return []
  }
}

export async function enginePayload(projectId: string): Promise<EnginePayload> {
  const p = await db.project.findUnique({
    where: { id: projectId },
    select: { engine: true, engineModel: true, engineCommand: true },
  })
  const engine = getEngine(p?.engine)
  return {
    id: engine.id,
    model: p?.engineModel || null,
    command: engine.id === 'custom' ? p?.engineCommand || null : null,
  }
}

/**
 * Send `execute` to one agent of the project. Returns the agent token id it
 * went to, or null when no agent is online (the prompt stays pending).
 */
export async function dispatchPrompt(projectId: string, prompt: { id: string; content: string }): Promise<string | null> {
  const io = global.socketIO
  if (!io) return null
  const online = await onlineAgentIds(projectId)
  if (online.length === 0) return null

  const project = await db.project.findUnique({ where: { id: projectId }, select: { machineId: true } })
  const target = project?.machineId && online.includes(project.machineId) ? project.machineId : online[0]

  io.to(`agent-${target}`).emit('execute', {
    promptId: prompt.id,
    content: prompt.content,
    engine: await enginePayload(projectId),
  })
  return target
}
