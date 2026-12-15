import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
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
