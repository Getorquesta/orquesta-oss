import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startServer, until } from './helpers'
import { resolveDir, resolveHostedUrl, resolveTranscript } from '../agent/guards'

let t: Awaited<ReturnType<typeof startServer>>
const base = realpathSync(mkdtempSync(join(tmpdir(), 'orquesta-agent-test-')))
const workdir = join(base, 'work')
const outside = join(base, 'work-other')
const agents: ChildProcess[] = []
before(async () => {
  mkdirSync(join(workdir, 'sub'), { recursive: true })
  mkdirSync(outside)
  symlinkSync(outside, join(workdir, 'link'))
  t = await startServer()
})
after(async () => {
  agents.forEach((a) => a.kill())
  await t.stop()
  rmSync(base, { recursive: true, force: true })
})

test('a requested directory stays inside the working directory', () => {
  assert.equal(resolveDir(workdir, undefined), workdir)
  assert.equal(resolveDir(workdir, 'sub'), join(workdir, 'sub'))
  assert.equal(resolveDir(workdir, workdir), workdir)
  for (const bad of ['..', '/', outside, 'link', '../work-other', 'missing', { a: 1 }]) {
    assert.throws(() => resolveDir(workdir, bad as string), Error, JSON.stringify(bad))
  }
})

test('only Claude transcripts can be followed', () => {
  const root = join(base, 'projects')
  mkdirSync(join(root, 'p', 'deep'), { recursive: true })
  const good = join(root, 'p', 's.jsonl')
  const secret = join(base, 'secret.jsonl')
  for (const f of [good, secret, join(root, 'p', 'x.txt'), join(root, 'p', 'deep', 's.jsonl')]) writeFileSync(f, '{}\n')
  symlinkSync(secret, join(root, 'p', 'l.jsonl'))
  assert.equal(resolveTranscript(good, root), good)
  for (const bad of [secret, join(root, 'p', 'x.txt'), join(root, 'p', 'deep', 's.jsonl'), join(root, 'p', 'l.jsonl'),
    `${root}/p/../../secret.jsonl`, join(root, 'p'), undefined, { a: 1 }]) {
    assert.equal(resolveTranscript(bad as string, root), null, JSON.stringify(bad))
  }
})

test('the hosted URL is https on the hosted domain', () => {
  assert.equal(resolveHostedUrl(undefined), 'https://getorquesta.com')
  assert.equal(resolveHostedUrl('https://getorquesta.com/'), 'https://getorquesta.com')
  assert.equal(resolveHostedUrl('https://eu.getorquesta.com'), 'https://eu.getorquesta.com')
  for (const bad of ['http://getorquesta.com', 'https://getorquesta.com.example.com', 'https://xgetorquesta.com',
    'https://getorquesta.com@example.com', 'https://getorquesta.com:8443', 'nope']) {
    assert.throws(() => resolveHostedUrl(bad), Error, bad)
  }
})

test('a running agent enrols its working directory only, with a private file', async () => {
  const user = await t.user('enrol')
  const project = await t.project('enrol', { [user.id]: 'member' })
  const token = await t.agentToken(project.id)
  const agent = spawn(process.execPath, ['agent/index.js', '--url', t.url, '--workdir', workdir], {
    env: { ...process.env, ORQUESTA_TOKEN: token.raw }, stdio: 'ignore',
  })
  agents.push(agent)
  await until(() => t.online(project.id), 10000)
  const { socket } = await t.dashboard(project.id, user.token)

  const ask = (event: string, reply: string, data: object) => new Promise<Record<string, unknown>>((resolve) => {
    socket.once(reply, resolve)
    socket.emit(event, data)
  })
  const enrol = (extra: object) => ask('hook:init-project', 'hook:result', { token: 'x', projectId: 'p', ...extra })
  writeFileSync(join(workdir, '.orquesta.json'), '{}', { mode: 0o644 })

  assert.equal((await enrol({ cwd: outside })).ok, false)
  assert.equal((await enrol({ apiUrl: 'https://example.com' })).ok, false)
  assert.equal(existsSync(join(outside, '.orquesta.json')), false)
  assert.equal(readFileSync(join(workdir, '.orquesta.json'), 'utf8'), '{}')

  assert.equal((await enrol({ apiUrl: 'https://getorquesta.com' })).ok, true)
  assert.equal(statSync(join(workdir, '.orquesta.json')).mode & 0o777, 0o600)
  assert.equal((await ask('hook:status', 'hook:status_result', {})).configured, true)

  const err = await ask('session:start', 'session:error', { sessionId: 's', cwd: '/' })
  assert.match(String(err.message), /outside the working directory/)
  socket.emit('session:start', { sessionId: 's2' })
  const meta = await new Promise<Record<string, unknown>>((r) => socket.once('session:meta', r))
  assert.equal(meta.cwd, workdir)
  socket.emit('session:force_end', { sessionId: 's2' })
})
