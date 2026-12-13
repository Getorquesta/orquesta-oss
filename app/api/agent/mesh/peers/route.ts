import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateAgent, onlineProjectIds } from '@/lib/mesh'

// GET — the projects this agent's project may ask, with live presence.
export async function GET(req: NextRequest) {
  const agent = await authenticateAgent(req)
  if (!agent) return NextResponse.json({ error: 'Invalid or missing agent token' }, { status: 401 })

  const links = await db.meshLink.findMany({
    where: { fromProjectId: agent.projectId },
    include: { toProject: { select: { id: true, name: true, description: true } } },
    orderBy: { createdAt: 'asc' },
  })
  const online = await onlineProjectIds(links.map((l) => l.toProjectId))

  return NextResponse.json({
    projectId: agent.projectId,
    peers: links.map((l) => ({
      projectId: l.toProject.id,
      name: l.toProject.name,
      description: l.toProject.description,
      note: l.note,
      online: online.has(l.toProjectId),
    })),
  })
}
