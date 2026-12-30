import { Server as SocketIOServer, Socket } from 'socket.io'
import type { Server as HttpServer } from 'http'
import { db } from './db'
import crypto from 'crypto'
import { ENGINES } from './engines'
import { completeMeshRequestForPrompt } from './mesh'

// Store on global so all Next.js module bundle instances share the same reference
declare global {
  // eslint-disable-next-line no-var
  var socketIO: SocketIOServer | undefined
}

export function getIO(): SocketIOServer {
  if (!global.socketIO) throw new Error('Socket.io not initialized. Call initSocketIO first.')
  return global.socketIO
}

export function initSocketIO(httpServer: HttpServer): SocketIOServer {
  if (global.socketIO) return global.socketIO

  // No CORS: dashboards are served from this same origin, agents are not browsers.
  global.socketIO = new SocketIOServer(httpServer, { path: '/api/socket' })

  global.socketIO.on('connection', (socket: Socket) => {
    const clientType = socket.handshake.query.type as string | undefined

    if (clientType === 'agent') {
      handleAgentConnection(socket)
    } else {
      handleDashboardConnection(socket)
    }
  })

  setInterval(() => {
    revalidateDashboards().catch((err) => console.error('[socket] Failed to revalidate dashboards:', err))
  }, REVALIDATE_MS).unref()

  console.log('[socket] Socket.io server initialized')
  return global.socketIO
}

// ── Agent connections ─────────────────────────────────────────────────────────

async function handleAgentConnection(socket: Socket) {
  const rawToken = socket.handshake.auth?.token as string | undefined
  if (!rawToken) {
    socket.emit('error', { message: 'No token provided' })
    socket.disconnect()
    return
  }

  const tokenHash = hashToken(rawToken)
  const agentToken = await db.agentToken.findFirst({
    where: { tokenHash, revokedAt: null },
    include: { project: true },
  })

  if (!agentToken) {
    socket.emit('error', { message: 'Invalid or revoked token' })
    socket.disconnect()
    return
  }

  const room = `project-${agentToken.projectId}`
  socket.join(room)
  socket.join(`agent-${agentToken.id}`)
  socket.join(agentsRoom(agentToken.projectId))
  socket.data.agentTokenId = agentToken.id
  socket.data.projectId = agentToken.projectId
  socket.data.isAgent = true

  // Update lastSeenAt
  await db.agentToken.update({
    where: { id: agentToken.id },
    data: { lastSeenAt: new Date() },
  })

  // Store agent config from handshake query
  const agentInfo = socket.handshake.query as Record<string, string>
  // Engines the agent found on its PATH — keep only ids we know.
  let engines: string | undefined
  try {
    const parsed = JSON.parse(agentInfo.engines || 'null')
    if (Array.isArray(parsed)) engines = JSON.stringify(parsed.filter((e) => typeof e === 'string' && ENGINES.some((k) => k.id === e)))
  } catch { /* old agents send nothing */ }
  try {
    await db.agentConfig.upsert({
      where: { agentTokenId: agentToken.id },
      create: {
        agentTokenId: agentToken.id,
        projectId: agentToken.projectId,
        hostname: agentInfo.hostname || null,
        os: agentInfo.os || null,
        nodeVersion: agentInfo.nodeVersion || null,
        agentVersion: agentInfo.agentVersion || null,
        cliPreference: agentInfo.cliPreference || 'auto',
        permissionMode: agentInfo.permissionMode || 'auto',
        workingDir: agentInfo.workingDir || null,
        engines: engines ?? null,
        lastConnectedAt: new Date(),
      },
      update: {
        hostname: agentInfo.hostname || undefined,
        os: agentInfo.os || undefined,
        nodeVersion: agentInfo.nodeVersion || undefined,
        agentVersion: agentInfo.agentVersion || undefined,
        cliPreference: agentInfo.cliPreference || undefined,
        permissionMode: agentInfo.permissionMode || undefined,
        workingDir: agentInfo.workingDir || undefined,
        engines,
        lastConnectedAt: new Date(),
      },
    })
  } catch (err) {
    console.error('[socket] Failed to save agent config:', err)
  }

  // Notify dashboard that agent came online
  socket.to(room).emit('agent:online', {
    agentTokenId: agentToken.id,
    projectId: agentToken.projectId,
    config: { hostname: agentInfo.hostname, cliPreference: agentInfo.cliPreference, permissionMode: agentInfo.permissionMode },
  })
  console.log(`[socket] Agent connected: ${agentToken.name} (project ${agentToken.projectId})`)

  // An agent may only write to prompts of its own project.
  const ownsPrompt = async (promptId: string) =>
    !!promptId && !!(await db.prompt.findFirst({
      where: { id: promptId, projectId: agentToken.projectId },
      select: { id: true },
    }))

  // ── Agent → Server events ─────────────────────────────────────────────────

  socket.on('log', async (data: {
    promptId: string
    level: string
    type: string
    message: string
    sequence: number
  }) => {
    try {
      if (!(await ownsPrompt(data.promptId))) return
      await db.agentLog.create({
        data: {
          promptId: data.promptId,
          level: data.level || 'info',
          type: data.type || 'text',
          message: data.message,
          sequence: data.sequence || 0,
        },
      })
      // Forward to dashboard
      socket.to(room).emit('log', data)
    } catch (err) {
      console.error('[socket] Failed to save log:', err)
    }
  })

  socket.on('git:commits', async (data: {
    promptId: string
    commits: Array<{
      hash: string
      message: string
      diff?: string
      filesChanged?: number
      insertions?: number
      deletions?: number
    }>
  }) => {
    try {
      if (!(await ownsPrompt(data.promptId))) return
      for (const commit of data.commits) {
        await db.gitCommit.create({
          data: {
            projectId: agentToken.projectId,
            promptId: data.promptId,
            hash: commit.hash,
            message: commit.message,
            diff: commit.diff,
            filesChanged: commit.filesChanged || 0,
            insertions: commit.insertions || 0,
            deletions: commit.deletions || 0,
          },
        })
      }
      socket.to(room).emit('git:commits', {
        promptId: data.promptId,
        commits: data.commits,
      })
    } catch (err) {
      console.error('[socket] Failed to save git commits:', err)
    }
  })

  socket.on('complete', async (data: {
    promptId: string
    exitCode: number
    tokensUsed?: number
    costCents?: number
    result?: string
  }) => {
    try {
      if (!(await ownsPrompt(data.promptId))) return
      const status = data.exitCode === 0 ? 'completed' : 'failed'
      await db.prompt.update({
        where: { id: data.promptId },
        data: {
          status,
          completedAt: new Date(),
          tokensUsed: data.tokensUsed,
          costCents: data.costCents,
          result: data.result,
        },
      })
      socket.to(room).emit('prompt:update', {
        promptId: data.promptId,
        status,
        tokensUsed: data.tokensUsed,
        costCents: data.costCents,
      })
      await completeMeshRequestForPrompt(data.promptId, status === 'completed', data.result)
      console.log(`[socket] Prompt ${data.promptId} ${status}`)
    } catch (err) {
      console.error('[socket] Failed to update prompt on complete:', err)
    }
  })

  // Interactive session events — forward to dashboard
  socket.on('session:started', (data) => socket.to(room).emit('session:started', data))
  socket.on('session:output', (data) => socket.to(room).emit('session:output', data))
  socket.on('session:meta', (data) => socket.to(room).emit('session:meta', data))
  socket.on('session:ended', (data) => socket.to(room).emit('session:ended', data))
  socket.on('session:error', (data) => socket.to(room).emit('session:error', data))

  // Hosted-hook enrollment results — forward to dashboard
  socket.on('hook:result', (data) => socket.to(room).emit('hook:result', data))
  socket.on('hook:status_result', (data) => socket.to(room).emit('hook:status_result', data))

  socket.on('disconnect', () => {
    socket.to(room).emit('agent:offline', { agentTokenId: agentToken.id, projectId: agentToken.projectId })
    console.log(`[socket] Agent disconnected: ${agentToken.name}`)
  })
}

// ── Dashboard connections ─────────────────────────────────────────────────────

// The projects a dashboard socket has joined, and the session that opened each.
// Kept on `socket.data` so access can be checked again after the join.
type Grants = Record<string, { userId: string; sessionId: string }>

// Dashboard events relayed to the project's agents. Never to other dashboards:
// some of them carry the sender's hosted token.
const DASHBOARD_EVENTS = [
  // Interactive session
  'session:start',
  'session:input',
  'session:resize',
  'session:force_end',
  // Hosted-hook enrollment (configure `.orquesta.json` + `.claude/settings.json`
  // so local CLI sessions report to a hosted project)
  'hook:init',
  'hook:init-project',
  'hook:status',
  // External session detection (import running CLIs)
  'sessions:external-list',
  'sessions:external-attach',
  'sessions:external-detach',
]

async function handleDashboardConnection(socket: Socket) {
  const grants: Grants = {}
  socket.data.grants = grants

  // Dashboard joins a project room after auth check
  socket.on('join:project', async (data: { projectId: string; sessionToken: string }) => {
    try {
      const { projectId, sessionToken } = data || {}
      if (typeof sessionToken !== 'string' || !sessionToken) {
        socket.emit('error', { message: 'Invalid session' })
        return
      }
      if (typeof projectId !== 'string' || !projectId) {
        socket.emit('error', { message: 'Access denied' })
        return
      }

      // Validate session token
      const session = await db.session.findFirst({
        where: { token: sessionToken, expiresAt: { gt: new Date() } },
        include: { user: true },
      })

      if (!session) {
        socket.emit('error', { message: 'Invalid session' })
        return
      }

      // Verify user is member of this project
      const member = await db.projectMember.findFirst({
        where: { userId: session.userId, projectId },
      })

      if (!member) {
        socket.emit('error', { message: 'Access denied' })
        return
      }

      const room = `project-${projectId}`
      grants[projectId] = { userId: session.userId, sessionId: session.id }
      socket.join(room)
      socket.data.userId = session.userId
      socket.data.projectId = projectId

      // Tell dashboard the current agent connection status immediately
      // so it doesn't have to wait for the next connect/disconnect event
      const roomSockets = await global.socketIO!.in(room).fetchSockets()
      const connectedAgents = roomSockets.filter((s) => s.data?.isAgent).length
      socket.emit('agent:status', { connectedAgents, projectId })
      socket.emit('joined', { projectId })
    } catch (err) {
      console.error('[socket] Dashboard join error:', err)
    }
  })

  // Each event waits for the one before it: the access check is async, and
  // keystrokes must reach the terminal in the order they were typed.
  let queue: Promise<void> = Promise.resolve()
  for (const event of DASHBOARD_EVENTS) {
    socket.on(event, (data) => {
      const projectId = socket.data.projectId as string | undefined
      queue = queue.then(async () => {
        const grant = projectId ? grants[projectId] : undefined
        if (!projectId || !grant) return
        if (!(await hasAccess(grant, projectId))) {
          dropFromProject(socket, projectId)
          return
        }
        socket.to(agentsRoom(projectId)).emit(event, event === 'sessions:external-list' ? data || {} : data)
      }).catch((err) => console.error(`[socket] Failed to relay ${event}:`, err))
    })
  }
}

/** Whether the session is still valid and its user still a member of the project. */
async function hasAccess(grant: Grants[string], projectId: string): Promise<boolean> {
  const session = await db.session.findFirst({
    where: {
      id: grant.sessionId,
      expiresAt: { gt: new Date() },
      user: { projectMembers: { some: { projectId } } },
    },
    select: { id: true },
  })
  return !!session
}

/** Take a dashboard socket out of a project; close it if it has no other. */
function dropFromProject(socket: Pick<Socket, 'data' | 'emit' | 'leave' | 'disconnect'>, projectId: string) {
  const grants = socket.data.grants as Grants
  delete grants[projectId]
  if (socket.data.projectId === projectId) delete socket.data.projectId
  socket.leave(`project-${projectId}`)
  socket.emit('error', { message: 'Access denied' })
  if (Object.keys(grants).length === 0) socket.disconnect(true)
}

// ── Access changes (called from the REST routes) ──────────────────────────────

/** Stop a removed member's open dashboards from receiving project events. */
export async function disconnectMember(userId: string, projectId: string) {
  const io = global.socketIO
  if (!io) return
  for (const socket of await io.in(`project-${projectId}`).fetchSockets()) {
    if ((socket.data?.grants as Grants | undefined)?.[projectId]?.userId === userId) {
      dropFromProject(socket as unknown as Socket, projectId)
    }
  }
}

// A dashboard that only watches sends nothing, so nothing else would notice that
// its session ended.
const REVALIDATE_MS = 30_000

/** Drop dashboards whose session or membership ended since they joined. */
export async function revalidateDashboards() {
  for (const socket of global.socketIO?.sockets.sockets.values() ?? []) {
    const grants = (socket.data.grants ?? {}) as Grants
    for (const [projectId, grant] of Object.entries(grants)) {
      // Skip a grant replaced by a newer join while this one was being checked.
      if (!(await hasAccess(grant, projectId)) && grants[projectId] === grant) dropFromProject(socket, projectId)
    }
  }
}

/** Close the live connections of a revoked agent token. */
export function disconnectAgent(agentTokenId: string) {
  global.socketIO?.in(`agent-${agentTokenId}`).disconnectSockets(true)
}

const agentsRoom = (projectId: string) => `agents-${projectId}`

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex')
}
