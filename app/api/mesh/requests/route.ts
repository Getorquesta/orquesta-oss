import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { membershipOf, sendMeshRequest, serializeRequest, MeshError } from '@/lib/mesh'

// POST { fromProjectId, toProjectId, content } — send a request from the
// dashboard, as a member of the asking project.
export async function POST(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers })
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const { fromProjectId, toProjectId, content } = body as Record<string, string | undefined>
  if (!fromProjectId || !toProjectId) {
    return NextResponse.json({ error: 'fromProjectId and toProjectId required' }, { status: 400 })
  }
  if (!(await membershipOf(session.user.id, fromProjectId))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  try {
    const request = await sendMeshRequest({
      fromProjectId,
      toProjectId,
      content: content || '',
      fromUserId: session.user.id,
    })
    return NextResponse.json({ request: serializeRequest(request) }, { status: 201 })
  } catch (err) {
    if (err instanceof MeshError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[api/mesh/requests POST]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
