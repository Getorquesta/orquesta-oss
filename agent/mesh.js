#!/usr/bin/env node
/**
 * Orquesta Agent Mesh — command-line client for agents.
 *
 * Lets an AI agent (Claude Code, Codex, a script…) hand work to another
 * project's agents and get the answer back. Zero dependencies (Node 18+).
 *
 *   node agent/mesh.js peers
 *   node agent/mesh.js ask <project-name|project-id> "<request>" [--wait] [--timeout 600]
 *   node agent/mesh.js status <request-id>
 *   node agent/mesh.js inbox            # requests other projects sent to this one
 *   node agent/mesh.js outbox           # requests this project sent
 *
 * Configuration (same as agent/index.js):
 *   ORQUESTA_URL   (or ORQUESTA_API_URL)  default http://localhost:3000
 *   ORQUESTA_TOKEN                         this project's oat_ agent token
 *   or --url / --token flags.
 */

const args = process.argv.slice(2)

function flag(name) {
  const i = args.indexOf(`--${name}`)
  if (i === -1) return undefined
  const v = args[i + 1]
  args.splice(i, v === undefined || v.startsWith('--') ? 1 : 2)
  return v === undefined || v.startsWith('--') ? true : v
}

const url = (flag('url') || process.env.ORQUESTA_API_URL || process.env.ORQUESTA_URL || 'http://localhost:3000').replace(/\/$/, '')
const token = flag('token') || process.env.ORQUESTA_TOKEN || ''
const wait = !!flag('wait')
const timeoutSec = Number(flag('timeout') || 600)
const json = !!flag('json')
const [command, ...rest] = args

function usage(code = 0) {
  console.log(`Usage:
  mesh peers                               projects this one may ask
  mesh ask <project> "<request>" [--wait]  send a request (by peer name or id)
  mesh status <request-id>                 check a request
  mesh inbox | outbox                      recent requests received / sent

Flags: --url <server> --token <oat_…> --timeout <seconds> --json`)
  process.exit(code)
}

async function api(path, init = {}) {
  const res = await fetch(url + path, {
    ...init,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...(init.headers || {}) },
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    console.error(`mesh: ${body.error || `HTTP ${res.status}`}`)
    process.exit(res.status === 401 ? 3 : 1)
  }
  return body
}

function printRequest(r) {
  if (json) return console.log(JSON.stringify(r, null, 2))
  console.log(`${r.id}  ${r.status}`)
  if (r.response) console.log(`\n${r.response}`)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function main() {
  if (!command || command === 'help' || command === '--help' || command === '-h') usage(0)
  if (!token) {
    console.error('mesh: set ORQUESTA_TOKEN (this project\'s oat_ token) or pass --token')
    process.exit(2)
  }

  if (command === 'peers') {
    const { peers } = await api('/api/agent/mesh/peers')
    if (json) return console.log(JSON.stringify(peers, null, 2))
    if (!peers.length) return console.log('No peers. Ask a project admin to allow a mesh link in the dashboard.')
    for (const p of peers) {
      console.log(`${p.online ? '●' : '○'} ${p.name}  (${p.projectId})${p.note ? `  — ${p.note}` : ''}`)
    }
    return
  }

  if (command === 'ask') {
    const [target, ...words] = rest
    const content = words.join(' ').trim()
    if (!target || !content) usage(1)
    const isId = /^c[a-z0-9]{20,}$/.test(target)
    const { request } = await api('/api/agent/mesh/requests', {
      method: 'POST',
      body: JSON.stringify(isId ? { toProjectId: target, content } : { toProject: target, content }),
    })
    if (!wait) {
      if (json) return console.log(JSON.stringify(request, null, 2))
      console.log(`Sent ${request.id}. Check it with: mesh status ${request.id}`)
      return
    }
    const deadline = Date.now() + timeoutSec * 1000
    let delay = 2000
    while (Date.now() < deadline) {
      await sleep(delay)
      delay = Math.min(delay * 1.5, 10000)
      const { request: r } = await api(`/api/agent/mesh/requests/${request.id}`)
      if (r.status === 'completed' || r.status === 'failed') {
        printRequest(r)
        process.exit(r.status === 'completed' ? 0 : 1)
      }
    }
    console.error(`mesh: still running after ${timeoutSec}s — check later with: mesh status ${request.id}`)
    process.exit(4)
  }

  if (command === 'status') {
    if (!rest[0]) usage(1)
    const { request } = await api(`/api/agent/mesh/requests/${encodeURIComponent(rest[0])}`)
    return printRequest(request)
  }

  if (command === 'inbox' || command === 'outbox') {
    const { requests } = await api(`/api/agent/mesh/requests?direction=${command === 'inbox' ? 'in' : 'out'}`)
    if (json) return console.log(JSON.stringify(requests, null, 2))
    if (!requests.length) return console.log('Nothing yet.')
    for (const r of requests) {
      console.log(`${r.id}  ${r.status.padEnd(9)}  ${r.content.replace(/\s+/g, ' ').slice(0, 80)}`)
    }
    return
  }

  usage(1)
}

main().catch((err) => {
  console.error(`mesh: ${err.message}`)
  process.exit(1)
})
