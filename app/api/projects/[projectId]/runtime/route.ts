import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { auth } from '@/lib/auth'
import { onlineAgentIds } from '@/lib/dispatch'
import { validateRuntime } from '@/lib/engines'

type Params = { params: Promise<{ projectId: string }> }

async function membership(req: NextRequest, projectId: string) {
  const session = await auth.api.getSession({ headers: req.headers })
  if (!session) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  const member = await db.projectMember.findFirst({ where: { userId: session.user.id, projectId } })
  if (!member) return { error: NextResponse.json({ error: 'Not found' }, { status: 404 }) }
  return { member }
}

async function snapshot(projectId: string) {
  const [project, tokens, online, promptCount] = await Promise.all([
    db.project.findUnique({
      where: { id: projectId },
      select: { engine: true, engineModel: true, engineCommand: true, machineId: true },
    }),
    db.agentToken.findMany({
      where: { projectId, revokedAt: null },
      include: { config: true },
      orderBy: { createdAt: 'asc' },
    }),
    onlineAgentIds(projectId),
    db.prompt.count({ where: { projectId } }),
  ])

  const machines = tokens.map((t) => {
    let engines: string[] | null = null
    try { engines = t.config?.engines ? JSON.parse(t.config.engines) : null } catch { /* ignore */ }
    return {
      id: t.id,
      name: t.name,
      hostname: t.config?.hostname ?? null,
      os: t.config?.os ?? null,
      workingDir: t.config?.workingDir ?? null,
      agentVersion: t.config?.agentVersion ?? null,
      engines,
      online: online.includes(t.id),
      lastSeenAt: t.lastSeenAt,
      connectedEver: !!t.config || !!t.lastSeenAt,
    }
  })

  return { ...project, machines, promptCount }
}

// GET — the project's engine, its machines (with what each can run) and
// enough state for the setup checklist.
export async function GET(req: NextRequest, { params }: Params) {
  const { projectId } = await params
  const m = await membership(req, projectId)
  if ('error' in m) return m.error
  return NextResponse.json({ ...(await snapshot(projectId)), role: m.member.role })
}

// PATCH { engine?, engineModel?, engineCommand?, machineId? } — owner/admin.
export async function PATCH(req: NextRequest, { params }: Params) {
  const { projectId } = await params
  const m = await membership(req, projectId)
  if ('error' in m) return m.error
  if (!['owner', 'admin'].includes(m.member.role)) {
    return NextResponse.json({ error: 'Only owners and admins can change the runtime' }, { status: 403 })
  }

  const body = await req.json().catch(() => ({}))
  const current = await db.project.findUnique({
    where: { id: projectId },
    select: { engine: true, engineModel: true, engineCommand: true },
  })
  if (!current) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const str = (v: unknown) => (typeof v === 'string' ? v.trim() || null : v === null ? null : undefined)
  const next = {
    engine: typeof body.engine === 'string' ? body.engine : current.engine,
    engineModel: str(body.engineModel) !== undefined ? str(body.engineModel) : current.engineModel,
    engineCommand: str(body.engineCommand) !== undefined ? str(body.engineCommand) : current.engineCommand,
  }
  const problem = validateRuntime(next)
  if (problem) return NextResponse.json({ error: problem }, { status: 400 })

  let machineId: string | null | undefined
  if (body.machineId === null || body.machineId === '') machineId = null
  else if (typeof body.machineId === 'string') {
    const token = await db.agentToken.findFirst({ where: { id: body.machineId, projectId, revokedAt: null } })
    if (!token) return NextResponse.json({ error: 'That machine is not connected to this project' }, { status: 400 })
    machineId = token.id
  }

  await db.project.update({
    where: { id: projectId },
    data: {
      engine: next.engine,
      engineModel: next.engineModel,
      engineCommand: next.engine === 'custom' ? next.engineCommand : current.engineCommand,
      ...(machineId !== undefined && { machineId }),
    },
  })
  return NextResponse.json({ ...(await snapshot(projectId)), role: m.member.role })
}
