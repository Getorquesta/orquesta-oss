import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { startServer } from './helpers'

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
