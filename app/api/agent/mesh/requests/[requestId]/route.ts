import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateAgent, serializeRequest } from '@/lib/mesh'

// GET — status and response of one request this agent's project sent or received.
export async function GET(req: NextRequest, { params }: { params: Promise<{ requestId: string }> }) {
  const agent = await authenticateAgent(req)
  if (!agent) return NextResponse.json({ error: 'Invalid or missing agent token' }, { status: 401 })

  const { requestId } = await params
  const request = await db.meshRequest.findFirst({
    where: {
      id: requestId,
      OR: [{ fromProjectId: agent.projectId }, { toProjectId: agent.projectId }],
    },
  })
  if (!request) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ request: serializeRequest(request) })
}
