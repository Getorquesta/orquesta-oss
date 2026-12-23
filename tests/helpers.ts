// Runs the socket layer and the route handlers against a throwaway SQLite file.
// Import this before anything from lib/: it sets DATABASE_URL.
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { io, type Socket } from 'socket.io-client'
import { NextRequest } from 'next/server'

const dir = mkdtempSync(join(tmpdir(), 'orquesta-oss-test-'))
process.env.DATABASE_URL = `file:${join(dir, 'test.db')}`
process.env.BETTER_AUTH_SECRET = 'test-only-not-a-real-secret-0123456789'
process.env.BETTER_AUTH_URL = 'http://localhost:3000'
execFileSync('npx', ['prisma', 'db', 'push', '--skip-generate'], { stdio: 'pipe' })

export async function startServer() {
  const { db } = await import('../lib/db')
  const { auth } = await import('../lib/auth')
  const { initSocketIO } = await import('../lib/socket')
  const { generateToken, hashToken } = await import('../lib/utils')

  const http = createServer()
  const server = initSocketIO(http)
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`
  const clients: Socket[] = []

  function connect(opts: Record<string, unknown> = {}): Socket {
    const client = io(url, { path: '/api/socket', transports: ['websocket'], reconnection: false, forceNew: true, ...opts })
    clients.push(client)
    return client
  }

  return {
    db,
    url,

    /** Whether an agent of the project is connected. */
    async online(projectId: string) {
      return (await server.in(`project-${projectId}`).fetchSockets()).some((s) => s.data.isAgent)
    },

    async user(name: string) {
      const res = await auth.api.signUpEmail({
        body: { name, email: `${name}-${Date.now()}@example.com`, password: 'fictitious-password' },
        asResponse: true,
      })
      const { token, user } = await res.json()
      return { id: user.id as string, email: user.email as string, token: token as string, cookie: res.headers.get('set-cookie')!.split(';')[0] }
    },

    project(name: string, members: Record<string, string>) {
      return db.project.create({
        data: { name, members: { create: Object.entries(members).map(([userId, role]) => ({ userId, role })) } },
        include: { members: true },
      })
    },

    async agentToken(projectId: string) {
      const raw = generateToken('oat')
      const row = await db.agentToken.create({ data: { projectId, name: 'test', tokenHash: hashToken(raw) } })
      return { id: row.id, raw }
    },

    async agent(raw: string, projectId: string) {
      const client = connect({ query: { type: 'agent' }, auth: { token: raw } })
      await until(async () => (await server.in(`project-${projectId}`).fetchSockets()).some((s) => s.data.isAgent))
      return client
    },

    /** A dashboard socket that asked to join; resolves to how that went. */
    async dashboard(projectId: unknown, sessionToken?: unknown) {
      const socket = connect()
      const outcome = new Promise<string>((resolve) => {
        socket.once('joined', () => resolve('joined'))
        socket.once('error', (e: { message: string }) => resolve(e.message))
      })
      socket.emit('join:project', { projectId, sessionToken })
      return { socket, outcome: await outcome }
    },

    async stop() {
      clients.forEach((c) => c.disconnect())
      await server.close()
      await db.$disconnect()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

export function request(method: string, body: unknown, headers: Record<string, string>) {
  return new NextRequest('http://localhost:3000/api/test', {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  })
}

/** Poll until `check` holds. */
export async function until(check: () => unknown, ms = 3000) {
  const end = Date.now() + ms
  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

/** Long enough for anything already sent on a local socket to arrive. */
export const settle = () => new Promise((r) => setTimeout(r, 300))
