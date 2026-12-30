import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { request, settle, startServer, until } from './helpers'

let t: Awaited<ReturnType<typeof startServer>>
before(async () => { t = await startServer() })
after(() => t.stop())

test('joining a project needs a session token and a project id', async () => {
  const owner = await t.user('join-owner')
  const project = await t.project('join', { [owner.id]: 'owner' })

  for (const token of [undefined, null, '', { startsWith: '' }, { not: '' }]) {
    assert.equal((await t.dashboard(project.id, token)).outcome, 'Invalid session', JSON.stringify(token))
  }
  assert.equal((await t.dashboard({ not: '' }, owner.token)).outcome, 'Access denied')
  assert.equal((await t.dashboard(project.id, owner.token)).outcome, 'joined')
})

test('joining a project needs a live session and membership', async () => {
  const owner = await t.user('live-owner')
  const outsider = await t.user('live-outsider')
  const project = await t.project('live', { [owner.id]: 'owner' })

  assert.equal((await t.dashboard(project.id, outsider.token)).outcome, 'Access denied')
  await t.db.session.updateMany({ where: { userId: owner.id }, data: { expiresAt: new Date(0) } })
  assert.equal((await t.dashboard(project.id, owner.token)).outcome, 'Invalid session')
})

test('terminal input reaches the agent in order, for any member', async () => {
  const member = await t.user('order-member')
  const project = await t.project('order', { [member.id]: 'member' })
  const agent = await t.agent((await t.agentToken(project.id)).raw, project.id)
  const { socket } = await t.dashboard(project.id, member.token)

  const got: number[] = []
  agent.on('session:input', (d: { data: number }) => got.push(d.data))
  const sent = Array.from({ length: 200 }, (_, i) => i)
  for (const data of sent) socket.emit('session:input', { sessionId: 's', data })
  await until(() => got.length === sent.length)
  assert.deepEqual(got, sent)
})

test('terminal events stop once membership or session is gone', async () => {
  for (const lose of ['member', 'session'] as const) {
    const user = await t.user(`lose-${lose}`)
    const project = await t.project(lose, { [user.id]: 'member' })
    const agent = await t.agent((await t.agentToken(project.id)).raw, project.id)
    const { socket } = await t.dashboard(project.id, user.token)

    let got = 0
    agent.on('session:start', () => got++)
    socket.emit('session:start', {})
    await until(() => got === 1)

    if (lose === 'member') await t.db.projectMember.deleteMany({ where: { userId: user.id } })
    else await t.db.session.deleteMany({ where: { userId: user.id } })
    socket.emit('session:start', {})
    await settle()
    assert.equal(got, 1, lose)
    assert.equal(socket.connected, false, lose)
  }
})

test('a removed member stops receiving that project only', async () => {
  const { DELETE } = await import('../app/api/projects/[projectId]/members/[memberId]/route')
  const owner = await t.user('remove-owner')
  const member = await t.user('remove-member')
  const roles = { [owner.id]: 'owner', [member.id]: 'member' }
  const project = await t.project('remove', roles)
  const other = await t.project('keep', roles)
  const agent = await t.agent((await t.agentToken(project.id)).raw, project.id)
  const otherAgent = await t.agent((await t.agentToken(other.id)).raw, other.id)

  const watching = async (token: string) => {
    const { socket } = await t.dashboard(project.id, token)
    const joined = new Promise((r) => socket.once('joined', r))
    socket.emit('join:project', { projectId: other.id, sessionToken: token })
    await joined
    const got: string[] = []
    socket.on('session:output', (d: { data: string }) => got.push(d.data))
    return got
  }
  const ownerGot = await watching(owner.token)
  const memberGot = await watching(member.token)

  const memberId = project.members.find((m) => m.userId === member.id)!.id
  const res = await DELETE(request('DELETE', undefined, { cookie: owner.cookie }), {
    params: Promise.resolve({ projectId: project.id, memberId }),
  })
  assert.equal(res.status, 200)

  agent.emit('session:output', { data: 'removed' })
  otherAgent.emit('session:output', { data: 'kept' })
  await until(() => ownerGot.length === 2)
  await settle()
  assert.deepEqual(memberGot, ['kept'])
})

test('revoking an agent token closes its connection', async () => {
  const byProject = await import('../app/api/projects/[projectId]/agent-tokens/[tokenId]/route')
  const byId = await import('../app/api/agents/[id]/route')
  const owner = await t.user('revoke-owner')
  const project = await t.project('revoke', { [owner.id]: 'owner' })
  const [a, b, kept] = [await t.agentToken(project.id), await t.agentToken(project.id), await t.agentToken(project.id)]
  const agentA = await t.agent(a.raw, project.id)
  const agentB = await t.agent(b.raw, project.id)
  const agentKept = await t.agent(kept.raw, project.id)
  await until(() => agentA.connected && agentB.connected && agentKept.connected)
  await settle()

  const req = () => request('DELETE', undefined, { cookie: owner.cookie })
  const resA = await byProject.DELETE(req(), { params: Promise.resolve({ projectId: project.id, tokenId: a.id }) })
  const resB = await byId.DELETE(req(), { params: Promise.resolve({ id: b.id }) })
  assert.deepEqual([resA.status, resB.status], [200, 200])
  await settle()
  assert.deepEqual([agentA.connected, agentB.connected, agentKept.connected], [false, false, true])
})

test('what a dashboard sends reaches the agents, not other dashboards', async () => {
  const owner = await t.user('relay-owner')
  const member = await t.user('relay-member')
  const project = await t.project('relay', { [owner.id]: 'owner', [member.id]: 'member' })
  const agent = await t.agent((await t.agentToken(project.id)).raw, project.id)
  const { socket } = await t.dashboard(project.id, owner.token)
  const { socket: other } = await t.dashboard(project.id, member.token)

  const seen: string[] = []
  const agentGot: string[] = []
  other.onAny((event) => seen.push(event))
  agent.onAny((event) => agentGot.push(event))
  seen.length = 0
  for (const event of ['session:start', 'hook:init', 'hook:init-project', 'sessions:external-data']) {
    socket.emit(event, { hostedToken: 'x', token: 'x' })
  }
  await until(() => agentGot.length === 3)
  await settle()
  assert.deepEqual(agentGot, ['session:start', 'hook:init', 'hook:init-project'])
  assert.deepEqual(seen, [])
})

test('only an owner or admin revokes an agent token', async () => {
  const { DELETE } = await import('../app/api/agents/[id]/route')
  const users = { owner: await t.user('del-owner'), admin: await t.user('del-admin'), member: await t.user('del-member') }
  const outsider = await t.user('del-outsider')
  const project = await t.project('del', Object.fromEntries(Object.entries(users).map(([role, u]) => [u.id, role])))
  const del = async (cookie: string) => {
    const { id } = await t.agentToken(project.id)
    const res = await DELETE(request('DELETE', undefined, { cookie }), { params: Promise.resolve({ id }) })
    return [res.status, !!(await t.db.agentToken.findUniqueOrThrow({ where: { id } })).revokedAt]
  }
  assert.deepEqual(await del(users.member.cookie), [403, false])
  assert.deepEqual(await del(outsider.cookie), [403, false])
  assert.deepEqual(await del(users.admin.cookie), [200, true])
  assert.deepEqual(await del(users.owner.cookie), [200, true])
})

test('a dashboard that only watches is dropped once its access ends', async () => {
  const { revalidateDashboards } = await import('../lib/socket')
  const owner = await t.user('watch-owner')
  const member = await t.user('watch-member')
  const project = await t.project('watch', { [owner.id]: 'owner', [member.id]: 'member' })
  const agent = await t.agent((await t.agentToken(project.id)).raw, project.id)
  const watching = await t.dashboard(project.id, owner.token)
  const ending = await t.dashboard(project.id, member.token)
  const got = [0, 0]
  watching.socket.on('session:output', () => got[0]++)
  ending.socket.on('session:output', () => got[1]++)

  await revalidateDashboards()
  agent.emit('session:output', { sessionId: 's', data: 'x' })
  await settle()
  assert.deepEqual(got, [1, 1])

  await t.db.session.deleteMany({ where: { userId: member.id } })
  await revalidateDashboards()
  agent.emit('session:output', { sessionId: 's', data: 'x' })
  await settle()
  assert.deepEqual(got, [2, 1])
  assert.deepEqual([watching.socket.connected, ending.socket.connected], [true, false])
})

test('a dropped project is no longer the current one', async () => {
  const { disconnectMember } = await import('../lib/socket')
  const user = await t.user('current')
  const roles = { [user.id]: 'member' }
  const first = await t.project('current-1', roles)
  const second = await t.project('current-2', roles)
  const { socket } = await t.dashboard(first.id, user.token)
  const joined = new Promise((resolve) => socket.once('joined', resolve))
  socket.emit('join:project', { projectId: second.id, sessionToken: user.token })
  await joined

  await disconnectMember(user.id, second.id)
  const server = global.socketIO!.sockets.sockets.get(socket.id!)!
  assert.deepEqual(Object.keys(server.data.grants), [first.id])
  assert.equal(server.data.projectId, undefined)
})

test('other sites cannot read the socket endpoint', async () => {
  const res = await fetch(`${t.url}/api/socket/?EIO=4&transport=polling`, { headers: { origin: 'https://example.com' } })
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('access-control-allow-origin'), null)
})
