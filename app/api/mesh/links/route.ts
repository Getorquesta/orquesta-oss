import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { auth } from '@/lib/auth'
import { isAdminRole, membershipOf } from '@/lib/mesh'

// POST { fromProjectId, toProjectId, note? } — allow `from` to ask `to`.
// You must be a member of `from` and an owner/admin of `to`: the project that
// will do the work is the one that consents to it.
export async function POST(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers })
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const { fromProjectId, toProjectId } = body as { fromProjectId?: string; toProjectId?: string }
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 280) || null : null
  if (!fromProjectId || !toProjectId) {
    return NextResponse.json({ error: 'fromProjectId and toProjectId required' }, { status: 400 })
  }
  if (fromProjectId === toProjectId) {
    return NextResponse.json({ error: 'a project cannot link to itself' }, { status: 400 })
  }

  const [from, to] = await Promise.all([
    membershipOf(session.user.id, fromProjectId),
    membershipOf(session.user.id, toProjectId),
  ])
  if (!from || !to) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (!isAdminRole(to.role)) {
    return NextResponse.json({ error: 'only an owner or admin of the receiving project can allow this' }, { status: 403 })
  }

  try {
    const link = await db.meshLink.create({
      data: { fromProjectId, toProjectId, note, createdById: session.user.id },
    })
    return NextResponse.json({ link }, { status: 201 })
  } catch (err: unknown) {
    if ((err as { code?: string }).code === 'P2002') {
      return NextResponse.json({ error: 'that link already exists' }, { status: 409 })
    }
    console.error('[api/mesh/links POST]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
