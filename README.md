<p align="center">
  <img src="https://raw.githubusercontent.com/Getorquesta/orquesta-oss/main/public/logo-mark.png" width="80" height="80" alt="Orquesta" />
</p>

<h1 align="center">Orquesta</h1>

<p align="center">
  <strong>Conduct a team of AI coding agents from one place.</strong><br/>
  Any engine: Claude Code, Codex, Gemini CLI, OpenCode, Aider, Ollama, or your own CLI.<br/>
  Any machine: your laptop, a GPU box, a cheap VPS. Self-hosted, MIT, one command.
</p>

<p align="center">
  <a href="https://github.com/Getorquesta/orquesta-oss/releases/latest"><img src="https://img.shields.io/github/v/release/Getorquesta/orquesta-oss?color=10b981" alt="Latest release" /></a>
  <a href="https://github.com/Getorquesta/orquesta-oss/stargazers"><img src="https://img.shields.io/github/stars/Getorquesta/orquesta-oss?style=flat&color=10b981" alt="Stars" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green.svg" alt="MIT" /></a>
  <img src="https://img.shields.io/badge/self--hosted-SQLite%20%C2%B7%20no%20cloud-black" alt="Self-hosted" />
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#engines-and-machines">Engines &amp; machines</a> ·
  <a href="#templates">Templates</a> ·
  <a href="#agent-mesh">Mesh</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

<p align="center">
  <img src="docs/demo.gif" alt="Create a five-agent team from a template, watch them ask each other for work on the mesh, then run a prompt with Codex on another machine" width="900">
</p>

---

## Why

Coding agents are good now. Running more than one is still a mess: a terminal per
agent, prompts lost in scrollback, no idea which machine did what, and every
tool locks you into its own model.

Orquesta treats each agent as a **player** and you as the **conductor**:

- **Bring any engine.** A project runs on Claude Code today and Codex tomorrow. Switch with a click, per project. Plug in any CLI that takes a prompt.
- **Pick the stage.** Every computer running the agent shows up as a machine, with the engines it has installed. Send a project to the GPU box, keep another on your laptop.
- **Start with a whole team.** Templates create a lead, frontend, backend, QA and docs agent, with their roles and who-talks-to-whom already wired.
- **Let agents delegate.** The mesh lets one agent hand a task to another and get the answer back.
- **See everything.** Every prompt, log line, result and cost, live in the browser, for the whole team.

Your code and keys never leave your machines. The server is a single Node process on SQLite.

## Quick start

**Docker (one command):**

```bash
git clone https://github.com/Getorquesta/orquesta-oss.git && cd orquesta-oss
docker compose up -d
```

Open **http://localhost:3000** and create an account. Data lives in `./data`; a
session secret is generated on first boot and kept there.

**Without Docker** (Node 20+):

```bash
git clone https://github.com/Getorquesta/orquesta-oss.git && cd orquesta-oss
npm install
cp .env.example .env    # then set BETTER_AUTH_SECRET: openssl rand -base64 32
npx prisma db push
npm run dev
```

**Connect your first machine.** Create a project (or a team from a template). The
setup checklist gives you a token and the exact command. On any computer with a
clone of this repo:

```bash
npm install            # once
ORQUESTA_URL=http://<server>:3000 node agent/index.js --token oat_…
```

The agent reports the machine's hostname, OS and installed engines, and the
checklist moves on by itself.

## Engines and machines

Each project has a **Runtime** tab: choose the engine, the optional model, and
the machine. Prompts run on exactly one machine: the one you picked if it's
online, otherwise the first online one.

| Engine | How it's run | Install |
|---|---|---|
| Claude Code | `claude -p … --output-format stream-json` (live tool logs, cost) | `npm i -g @anthropic-ai/claude-code` |
| Codex CLI | `codex exec [-m model] …` | `npm i -g @openai/codex` |
| Gemini CLI | `gemini [-m model] -p …` | `npm i -g @google/gemini-cli` |
| OpenCode | `opencode run [-m model] …` | `npm i -g opencode-ai` |
| Aider | `aider --yes-always --message …` | `pip install aider-install && aider-install` |
| Ollama | `ollama run <model> …` (answers only, no file edits) | [ollama.com](https://ollama.com) |
| Custom | your template, e.g. `my-agent --task "{prompt}"` | anything |

Prompts are passed as one argument. No shell is involved, so a prompt is never
run as a command. Custom commands only run on machines that opt in:

```bash
node agent/index.js --token oat_… --allow-custom-engine
```

Other agent flags: `--workdir <dir>` (where prompts run), `--auto-approve` (let
engines edit without asking, in their own accept-edits mode). Each binary can be
overridden, e.g. `CODEX_PATH=/opt/codex`.

## Templates

**Templates** creates a whole team in one step. Each agent gets its own project,
a role written to its `CLAUDE.md` (what it does and doesn't do, who its peers
are), a token, and mesh links to the agents it works with.

| Template | Agents |
|---|---|
| Product squad | Tech lead · Frontend · Backend · QA · Docs |
| Open-source maintainer | Maintainer · Triage · Reviewer · Release manager · Docs |
| SaaS operations | Ops lead · Support · SRE · Analytics · Security |
| Research & content | Editor · Researcher · Writer · Fact-checker |

Pick the agents you want, name the team, and copy one start command per agent.

## Agent mesh

A mesh link says *project A may hand work to project B*. Only an owner of B can
create it. From inside a running agent:

```bash
node agent/mesh.js peers                       # who can I ask?
node agent/mesh.js ask <projectId> "Add an index on users.email and tell me the migration name"
```

The request becomes a prompt on B's machine; when it finishes, the result goes
back to A. The **Mesh** view shows the graph and the live traffic.

## Architecture

```
 Browser (dashboard) ──HTTP/WebSocket──▶  Orquesta server  ◀──WebSocket (oat_ token)── Agent on machine 1  ─▶ claude / codex / …
                                          Next.js + Socket.io                          Agent on machine 2  ─▶ ollama / gemini / …
                                          Prisma + SQLite                              Agent on machine N  ─▶ your CLI
```

| Layer | Technology |
|---|---|
| Server | Next.js 15 + custom `server.ts` with Socket.io |
| Database | Prisma + SQLite (Postgres works by swapping `DATABASE_URL`) |
| Auth | better-auth (email/password, multi-user) |
| Agent | `agent/index.js`, plain Node, only `socket.io-client` |
| UI | React 19, Tailwind CSS v4 |

Key files: `server.ts`, `lib/socket.ts` (agent relay), `lib/dispatch.ts`
(which machine runs a prompt), `lib/engines.ts` and `agent/engines.js` (engine
catalog and launch recipes), `lib/mesh.ts`, `lib/templates.ts`.

## Configuration

| Variable | Default | |
|---|---|---|
| `DATABASE_URL` | `file:./data/dev.db` | SQLite file or Postgres URL |
| `BETTER_AUTH_SECRET` | — | Signs sessions. Required outside Docker (`openssl rand -base64 32`); Docker generates one if unset |
| `BETTER_AUTH_URL` / `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Public URL of the server |
| `PORT` | `3000` | |
| `HOSTNAME` | `localhost` (`0.0.0.0` in Docker) | Interface to bind. Set `0.0.0.0` so agents on other machines can reach it |

## Security

Agents run AI tools that edit files and run commands on their machine. Read
[SECURITY.md](SECURITY.md) before exposing the server to a network. Report
vulnerabilities to security@getorquesta.com, not in public issues.

## Contributing

Issues and PRs are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). Good first
contributions: a launch recipe for a new engine (`agent/engines.js` +
`lib/engines.ts`), a new team template (`lib/templates.ts`).

## Related

- [orquesta-terminal](https://github.com/Getorquesta/orquesta-terminal): a terminal workspace that connects to this server
- [getorquesta.com](https://getorquesta.com): hosted Orquesta, if you'd rather not run it yourself

## License

[MIT](LICENSE)
