// Agent Mesh — lets the agents of one project hand work to the agents of
// another, over explicit, directed links (see MeshLink in prisma/schema.prisma).
//
//   project A ──MeshLink──▶ project B
//
// An agent (or a person) in A sends a MeshRequest to B. It becomes a Prompt in
// B and is dispatched to B's agents like any other prompt. When B's agent
// reports `complete`, the result is copied back onto the request and pushed to
// A's room as `mesh:response`.

import type { NextRequest } from 'next/server'
import { db } from './db'
import { dispatchPrompt } from './dispatch'
import { hashToken } from './utils'

export const MESH_MAX_CONTENT = 20_000

export type MeshRequestStatus = 'pending' | 'running' | 'completed' | 'failed'

// ── Auth helpers ─────────────────────────────────────────────────────────────

/** Resolve the `oat_` agent token on a request (Bearer or x-agent-token). */
export async function authenticateAgent(req: NextRequest) {
  const header = req.headers.get('authorization') || ''
  const raw = header.toLowerCase().startsWith('bearer ')
    ? header.slice(7).trim()
    : (req.headers.get('x-agent-token') || '').trim()
  if (!raw) return null
  const token = await db.agentToken.findFirst({
    where: { tokenHash: hashToken(raw), revokedAt: null },
  })
  if (token) {
    await db.agentToken.update({ where: { id: token.id }, data: { lastSeenAt: new Date() } })
  }
  return token
}

export async function membershipOf(userId: string, projectId: string) {
  return db.projectMember.findFirst({ where: { userId, projectId } })
}

export function isAdminRole(role: string | undefined) {
  return role === 'owner' || role === 'admin'
}

// ── Presence ─────────────────────────────────────────────────────────────────

/** Project ids that have at least one agent socket connected right now. */
export async function onlineProjectIds(projectIds: string[]): Promise<Set<string>> {
  const online = new Set<string>()
  const io = global.socketIO
  if (!io) return online
  await Promise.all(
    projectIds.map(async (id) => {
      try {
        const sockets = await io.in(`project-${id}`).fetchSockets()
        if (sockets.some((s) => s.data?.isAgent)) online.add(id)
      } catch {
        /* presence is best-effort */
      }
    })
  )
  return online
}

// ── Sending ──────────────────────────────────────────────────────────────────

export class MeshError extends Error {
  constructor(message: string, public status: number) {
    super(message)
  }
}

/**
 * Create a request from `fromProjectId` to `toProjectId` and dispatch it to the
 * target project's agents. Throws MeshError if no link allows it.
 */
export async function sendMeshRequest(opts: {
  fromProjectId: string
  toProjectId: string
  content: string
  fromAgentTokenId?: string
  fromUserId?: string
}) {
  const content = opts.content?.trim()
  if (!content) throw new MeshError('content required', 400)
  if (content.length > MESH_MAX_CONTENT) throw new MeshError(`content exceeds ${MESH_MAX_CONTENT} characters`, 413)
  if (opts.fromProjectId === opts.toProjectId) throw new MeshError('a project cannot ask itself', 400)

  const link = await db.meshLink.findUnique({
    where: { fromProjectId_toProjectId: { fromProjectId: opts.fromProjectId, toProjectId: opts.toProjectId } },
    include: { fromProject: { select: { name: true } } },
  })
  if (!link) throw new MeshError('no mesh link allows this project to ask that one', 403)

  // The prompt is owned by whoever asked, or — for an agent — by the person who
  // granted the link, so the target project's history always names a human.
  const ownerId = opts.fromUserId || link.createdById
  const header = `[Mesh request from project "${link.fromProject.name}"]\n\n`

  const { request: created, prompt } = await db.$transaction(async (tx) => {
    const prompt = await tx.prompt.create({
      data: {
        projectId: opts.toProjectId,
        userId: ownerId,
        content: header + content,
        source: 'mesh',
        status: 'pending',
      },
    })
    const request = await tx.meshRequest.create({
      data: {
        fromProjectId: opts.fromProjectId,
        toProjectId: opts.toProjectId,
        fromAgentTokenId: opts.fromAgentTokenId,
        fromUserId: opts.fromUserId,
        content,
        status: 'pending',
        promptId: prompt.id,
      },
    })
    return { request, prompt }
  })

  // It runs only if an agent took it. The agent may already have finished by the
  // time this is stored, hence the `pending` condition.
  let request = created
  if (await dispatchPrompt(opts.toProjectId, prompt)) {
    await db.$transaction([
      db.prompt.updateMany({ where: { id: prompt.id, status: 'pending' }, data: { status: 'running', startedAt: new Date() } }),
      db.meshRequest.updateMany({ where: { id: created.id, status: 'pending' }, data: { status: 'running' } }),
    ])
    request = await db.meshRequest.findUniqueOrThrow({ where: { id: created.id } })
  }

  const io = global.socketIO
  if (io) {
    const event = serializeRequest(request)
    io.to(`project-${opts.fromProjectId}`).emit('mesh:request', event)
    io.to(`project-${opts.toProjectId}`).emit('mesh:request', event)
  }

  return request
}

// ── Completion (called from the socket `complete` handler) ───────────────────

export async function completeMeshRequestForPrompt(promptId: string, ok: boolean, result?: string) {
  const request = await db.meshRequest.findUnique({ where: { promptId } })
  if (!request) return
  const updated = await db.meshRequest.update({
    where: { id: request.id },
    data: {
      status: ok ? 'completed' : 'failed',
      response: result ?? null,
      completedAt: new Date(),
    },
  })
  const io = global.socketIO
  if (io) {
    const event = serializeRequest(updated)
    io.to(`project-${updated.fromProjectId}`).emit('mesh:response', event)
    io.to(`project-${updated.toProjectId}`).emit('mesh:response', event)
  }
}

export function serializeRequest(r: {
  id: string
  fromProjectId: string
  toProjectId: string
  fromAgentTokenId: string | null
  fromUserId: string | null
  content: string
  status: string
  response: string | null
  promptId: string | null
  createdAt: Date
  completedAt: Date | null
}) {
  return {
    id: r.id,
    fromProjectId: r.fromProjectId,
    toProjectId: r.toProjectId,
    from: r.fromAgentTokenId ? 'agent' : 'user',
    content: r.content,
    status: r.status as MeshRequestStatus,
    response: r.response,
    promptId: r.promptId,
    createdAt: r.createdAt.toISOString(),
    completedAt: r.completedAt?.toISOString() ?? null,
  }
}
