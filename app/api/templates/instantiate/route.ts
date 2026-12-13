import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { auth } from '@/lib/auth'
import { generateToken, hashToken } from '@/lib/utils'
import { buildClaudeMd, edgesFor, getBlueprint, MAX_TEAM_NAME } from '@/lib/templates'

// POST { blueprintId, teamName, agentIds? } — create a whole team from a
// template: one project per agent (CLAUDE.md = its role), one agent token per
// project, and the template's mesh links between them. All or nothing.
export async function POST(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers })
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const bp = typeof body.blueprintId === 'string' ? getBlueprint(body.blueprintId) : undefined
  if (!bp) return NextResponse.json({ error: 'Unknown template' }, { status: 404 })

  const teamName = (typeof body.teamName === 'string' ? body.teamName : '').trim() || bp.name
  if (teamName.length > MAX_TEAM_NAME) {
    return NextResponse.json({ error: `team name is limited to ${MAX_TEAM_NAME} characters` }, { status: 400 })
  }

  const wanted: string[] = Array.isArray(body.agentIds) && body.agentIds.length
    ? body.agentIds.filter((id: unknown): id is string => typeof id === 'string')
    : bp.agents.map((a) => a.id)
  const agents = bp.agents.filter((a) => wanted.includes(a.id))
  if (agents.length === 0) return NextResponse.json({ error: 'pick at least one agent' }, { status: 400 })

  const selected = new Set(agents.map((a) => a.id))
  const edges = edgesFor(bp, selected)
  const userId = session.user.id

  try {
    const created = await db.$transaction(async (tx) => {
      const out: { agentId: string; projectId: string; name: string; rawToken: string }[] = []
      for (const agent of agents) {
        const peers = edges
          .filter((e) => e.from === agent.id)
          .map((e) => agents.find((a) => a.id === e.to)!)
        const name = `${teamName} · ${agent.name}`
        const rawToken = generateToken('oat')
        const project = await tx.project.create({
          data: {
            name,
            description: agent.summary,
            claudeMd: buildClaudeMd(bp, agent, teamName, peers),
            members: { create: { userId, role: 'owner' } },
            agentTokens: { create: { name: `${agent.name} agent`, tokenHash: hashToken(rawToken) } },
          },
        })
        out.push({ agentId: agent.id, projectId: project.id, name, rawToken })
      }
      const idOf = (agentId: string) => out.find((o) => o.agentId === agentId)!.projectId
      for (const e of edges) {
        await tx.meshLink.create({
          data: { fromProjectId: idOf(e.from), toProjectId: idOf(e.to), note: e.why, createdById: userId },
        })
      }
      return out
    })

    return NextResponse.json({
      blueprintId: bp.id,
      teamName,
      links: edges.length,
      // Raw tokens are returned once, here, and never stored in plaintext.
      agents: created.map((c) => {
        const t = agents.find((a) => a.id === c.agentId)!
        return { ...c, starters: t.starters }
      }),
    }, { status: 201 })
  } catch (err) {
    console.error('[api/templates/instantiate POST]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
