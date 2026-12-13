import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { auth } from '@/lib/auth'
import { isAdminRole, onlineProjectIds, serializeRequest } from '@/lib/mesh'

// GET — the mesh as the signed-in user can see it: their projects (nodes), the
// links between them (edges) and recent requests over those links.
export async function GET(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers })
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const memberships = await db.projectMember.findMany({
    where: { userId: session.user.id },
    include: { project: { select: { id: true, name: true, description: true } } },
    orderBy: { joinedAt: 'asc' },
  })
  const ids = memberships.map((m) => m.projectId)
  const online = await onlineProjectIds(ids)

  const [links, requests] = await Promise.all([
    db.meshLink.findMany({
      where: { fromProjectId: { in: ids }, toProjectId: { in: ids } },
      include: { createdBy: { select: { name: true } } },
      orderBy: { createdAt: 'asc' },
    }),
    db.meshRequest.findMany({
      where: { OR: [{ fromProjectId: { in: ids } }, { toProjectId: { in: ids } }] },
      orderBy: { createdAt: 'desc' },
      take: 40,
    }),
  ])

  return NextResponse.json({
    projects: memberships.map((m) => ({
      id: m.project.id,
      name: m.project.name,
      description: m.project.description,
      role: m.role,
      canManage: isAdminRole(m.role),
      online: online.has(m.projectId),
    })),
    links: links.map((l) => ({
      id: l.id,
      fromProjectId: l.fromProjectId,
      toProjectId: l.toProjectId,
      note: l.note,
      createdBy: l.createdBy.name,
      createdAt: l.createdAt.toISOString(),
    })),
    requests: requests.map(serializeRequest),
  })
}
