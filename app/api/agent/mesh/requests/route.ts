import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateAgent, sendMeshRequest, serializeRequest, MeshError } from '@/lib/mesh'

// POST { toProjectId | toProject, content } — hand work to a peer project.
export async function POST(req: NextRequest) {
  const agent = await authenticateAgent(req)
  if (!agent) return NextResponse.json({ error: 'Invalid or missing agent token' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  let toProjectId: string | undefined = body.toProjectId
  // Accept a peer's name too, so agents can say `ask backend "…"`.
  if (!toProjectId && typeof body.toProject === 'string') {
    const match = await db.meshLink.findMany({
      where: { fromProjectId: agent.projectId, toProject: { name: body.toProject } },
      select: { toProjectId: true },
    })
    if (match.length > 1) {
      return NextResponse.json({ error: 'several peers share that name; use toProjectId' }, { status: 409 })
    }
    toProjectId = match[0]?.toProjectId
    if (!toProjectId) {
      return NextResponse.json(
        { error: `no peer named "${body.toProject}" — list the projects you may ask with \`mesh peers\`` },
        { status: 404 }
      )
    }
  }
  if (!toProjectId) return NextResponse.json({ error: 'toProjectId (or a peer name in toProject) required' }, { status: 400 })

  try {
    const request = await sendMeshRequest({
      fromProjectId: agent.projectId,
      toProjectId,
      content: body.content,
      fromAgentTokenId: agent.id,
    })
    return NextResponse.json({ request: serializeRequest(request) }, { status: 201 })
  } catch (err) {
    if (err instanceof MeshError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[api/agent/mesh/requests POST]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// GET ?direction=out|in — this project's recent mesh traffic.
export async function GET(req: NextRequest) {
  const agent = await authenticateAgent(req)
  if (!agent) return NextResponse.json({ error: 'Invalid or missing agent token' }, { status: 401 })

  const direction = req.nextUrl.searchParams.get('direction') === 'in' ? 'in' : 'out'
  const requests = await db.meshRequest.findMany({
    where: direction === 'in' ? { toProjectId: agent.projectId } : { fromProjectId: agent.projectId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  })
  return NextResponse.json({ direction, requests: requests.map(serializeRequest) })
}
