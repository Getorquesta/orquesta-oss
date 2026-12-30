import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { request, startServer } from './helpers'

let t: Awaited<ReturnType<typeof startServer>>
before(async () => { t = await startServer() })
after(() => t.stop())

test('a prompt is updated only from its own project', async () => {
  const { PATCH } = await import('../app/api/prompts/[promptId]/route')
  const member = await t.user('prompt-member')
  const outsider = await t.user('prompt-outsider')
  const project = await t.project('prompt', { [member.id]: 'member' })
  const other = await t.project('other', { [outsider.id]: 'owner' })
  const agent = await t.agentToken(project.id)
  const otherAgent = await t.agentToken(other.id)
  const prompt = await t.db.prompt.create({ data: { projectId: project.id, userId: member.id, content: 'hi' } })

  const patch = async (headers: Record<string, string>, body: unknown, promptId = prompt.id) =>
    (await PATCH(request('PATCH', body, headers), { params: Promise.resolve({ promptId }) })).status
  const stored = () => t.db.prompt.findUniqueOrThrow({ where: { id: prompt.id } })

  assert.equal(await patch({}, { result: 'x' }), 401)
  assert.equal(await patch({ 'x-agent-token': 'oat_unknown' }, { result: 'x' }), 401)
  assert.equal(await patch({ 'x-agent-token': otherAgent.raw }, { result: 'x' }), 403)
  assert.equal(await patch({ cookie: outsider.cookie }, { result: 'x' }), 403)
  assert.equal((await stored()).result, null)

  assert.equal(await patch({ 'x-agent-token': agent.raw }, { status: 'completed', result: 'done' }), 200)
  assert.deepEqual([(await stored()).status, (await stored()).result], ['completed', 'done'])
  assert.equal(await patch({ cookie: member.cookie }, { result: 'edited' }), 200)
  assert.equal((await stored()).result, 'edited')
  assert.equal(await patch({ cookie: member.cookie }, {}, 'missing'), 404)
})

test('an agent logs only to prompts of its own project', async () => {
  const { POST } = await import('../app/api/agent/logs/route')
  const user = await t.user('logs-user')
  const project = await t.project('logs', { [user.id]: 'owner' })
  const other = await t.project('logs-other', { [user.id]: 'owner' })
  const agent = await t.agentToken(project.id)
  const newPrompt = (projectId: string) => t.db.prompt.create({ data: { projectId, userId: user.id, content: 'hi' } })
  const own = await newPrompt(project.id)
  const own2 = await newPrompt(project.id)
  const foreign = await newPrompt(other.id)

  const post = async (body: unknown) => (await POST(request('POST', body, { 'x-agent-token': agent.raw }))).status
  const log = (promptId: unknown) => ({ promptId, message: 'x' })
  const count = () => t.db.agentLog.count({ where: { promptId: { in: [own.id, own2.id, foreign.id] } } })

  assert.equal(await post(log(foreign.id)), 404)
  assert.equal(await post(log('missing')), 404)
  // One foreign prompt rejects the whole batch
  assert.equal(await post([log(own.id), log(foreign.id)]), 404)
  for (const bad of [log(undefined), log(''), log({ not: '' }), null]) {
    assert.equal(await post([bad]), 400, JSON.stringify(bad))
  }
  assert.equal(await count(), 0)

  assert.equal(await post(log(own.id)), 200)
  assert.equal(await post([log(own.id), log(own.id), log(own2.id)]), 200)
  assert.equal(await count(), 4)
})

test('inviting a member takes an email address', async () => {
  const { POST } = await import('../app/api/projects/[projectId]/members/route')
  const owner = await t.user('invite-owner')
  const guest = await t.user('invite-guest')
  const project = await t.project('invite', { [owner.id]: 'owner' })

  const invite = async (email: unknown) =>
    (await POST(request('POST', { email }, { cookie: owner.cookie }), { params: Promise.resolve({ projectId: project.id }) })).status
  for (const email of [undefined, '', { not: owner.email }, { startsWith: 'invite-g' }, [guest.email]]) {
    assert.equal(await invite(email), 400, JSON.stringify(email))
  }
  assert.equal(await t.db.projectMember.count({ where: { projectId: project.id } }), 1)
  assert.equal(await invite(guest.email), 201)
})

test('the hosted proxy needs a session, https and no redirects', async (ctx) => {
  const { POST } = await import('../app/api/hosted/proxy/route')
  const user = await t.user('proxy-user')
  let status = 200
  const calls: RequestInit[] = []
  ctx.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    calls.push(init)
    return new Response('{}', { status, headers: status === 302 ? { location: 'https://example.com' } : {} })
  })
  const post = async (url: string, cookie = user.cookie) =>
    (await POST(request('POST', { url, token: 'x' }, { cookie }))).status

  assert.equal(await post('https://getorquesta.com/api', ''), 401)
  assert.equal(await post('http://getorquesta.com/api'), 403)
  assert.equal(await post('https://getorquesta.com:8443/api'), 403)
  assert.equal(await post('https://example.com/api'), 403)
  assert.equal(calls.length, 0)
  assert.equal(await post('https://getorquesta.com/api'), 200)
  assert.equal(calls[0].redirect, 'manual')
  status = 302
  assert.equal(await post('https://getorquesta.com/api'), 502)
})

test('a project keeps a valid name', async () => {
  const { PATCH } = await import('../app/api/projects/[projectId]/route')
  const owner = await t.user('rename-owner')
  const project = await t.project('before', { [owner.id]: 'owner' })
  const patch = async (body: unknown) =>
    (await PATCH(request('PATCH', body, { cookie: owner.cookie }), { params: Promise.resolve({ projectId: project.id }) })).status

  for (const body of [{ name: '' }, { name: '  ' }, { name: 1 }, { name: null }, { name: ['x'] }, { description: 1 }]) {
    assert.equal(await patch(body), 400, JSON.stringify(body))
  }
  assert.equal(await patch({ name: ' after ' }), 200)
  assert.equal((await t.db.project.findUniqueOrThrow({ where: { id: project.id } })).name, 'after')
})

test('a mesh request runs only when an agent takes it', async () => {
  const { sendMeshRequest } = await import('../lib/mesh')
  const owner = await t.user('mesh-owner')
  const from = await t.project('mesh-from', { [owner.id]: 'owner' })
  const to = await t.project('mesh-to', { [owner.id]: 'owner' })
  await t.db.meshLink.create({ data: { fromProjectId: from.id, toProjectId: to.id, createdById: owner.id } })
  const send = async () => {
    const request = await sendMeshRequest({ fromProjectId: from.id, toProjectId: to.id, content: 'hi', fromUserId: owner.id })
    const prompt = await t.db.prompt.findUniqueOrThrow({ where: { id: request.promptId! } })
    return [request.status, prompt.status, prompt.startedAt !== null]
  }

  assert.deepEqual(await send(), ['pending', 'pending', false])
  await t.agent((await t.agentToken(to.id)).raw, to.id)
  assert.deepEqual(await send(), ['running', 'running', true])
})

test('prompt history is limited to current projects and a page at a time', async () => {
  const { GET } = await import('../app/api/orquesta-cli/prompts/route')
  const { hashToken } = await import('../lib/utils')
  const user = await t.user('history')
  const project = await t.project('history', { [user.id]: 'member' })
  await t.db.cliToken.create({ data: { userId: user.id, name: 'test', tokenHash: hashToken('oclt_history') } })
  await t.db.prompt.createMany({
    data: Array.from({ length: 205 }, () => ({ projectId: project.id, userId: user.id, content: 'x', source: 'cli' })),
  })
  const count = async (query: string) => {
    const res = await GET(new NextRequest(`http://localhost:3000/api/x${query}`, { headers: { authorization: 'Bearer oclt_history' } }))
    return (await res.json()).prompts.length
  }

  assert.deepEqual([await count(''), await count('?limit=2'), await count('?limit=x')], [50, 2, 50])
  assert.deepEqual([await count('?limit=100000'), await count('?limit=-5')], [200, 1])
  await t.db.projectMember.deleteMany({ where: { userId: user.id } })
  assert.equal(await count(''), 0)
})

test('an agent log batch is bounded', async () => {
  const { POST } = await import('../app/api/agent/logs/route')
  const user = await t.user('batch')
  const project = await t.project('batch', { [user.id]: 'owner' })
  const agent = await t.agentToken(project.id)
  const { id: promptId } = await t.db.prompt.create({ data: { projectId: project.id, userId: user.id, content: 'hi' } })
  const post = async (body: unknown) => (await POST(request('POST', body, { 'x-agent-token': agent.raw }))).status

  assert.equal(await post(Array.from({ length: 1001 }, () => ({ promptId, message: 'x' }))), 413)
  assert.equal(await post({ promptId, message: 'x'.repeat(1_000_001) }), 413)
  assert.equal(await post({ promptId, message: 1 }), 400)
  assert.equal(await t.db.agentLog.count({ where: { promptId } }), 0)
})
