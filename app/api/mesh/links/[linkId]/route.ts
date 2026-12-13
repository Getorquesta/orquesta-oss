import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { auth } from '@/lib/auth'
import { isAdminRole, membershipOf } from '@/lib/mesh'

// DELETE — revoke a link. Owners/admins of either end may cut it.
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ linkId: string }> }) {
  const session = await auth.api.getSession({ headers: req.headers })
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { linkId } = await params
  const link = await db.meshLink.findUnique({ where: { id: linkId } })
  if (!link) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const [from, to] = await Promise.all([
    membershipOf(session.user.id, link.fromProjectId),
    membershipOf(session.user.id, link.toProjectId),
  ])
  if (!from && !to) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (!isAdminRole(from?.role) && !isAdminRole(to?.role)) {
    return NextResponse.json({ error: 'only an owner or admin of either project can remove this link' }, { status: 403 })
  }

  await db.meshLink.delete({ where: { id: linkId } })
  return NextResponse.json({ ok: true })
}
