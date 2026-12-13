# Security

Orquesta OSS is a backend you run yourself: it holds your accounts, your project
data and the tokens your agents authenticate with. This document says what it
protects, what it does not, and how to report a problem.

## Reporting a vulnerability

Email **security@getorquesta.com** with steps to reproduce. Please do not open a
public issue for anything exploitable. We aim to acknowledge within 72 hours.

## Before you expose it to a network

- **Set `BETTER_AUTH_SECRET` to a value you generated** — `openssl rand -base64 32`.
  It signs every session. The Docker image generates one per install on first
  boot if you set none, and keeps it in the data volume (`/app/data/.auth-secret`)
  — never a default baked into the repo or the image, which everyone could read.
- **Terminate TLS in front of it.** The server speaks plain HTTP; session
  cookies and agent tokens are only as private as the transport.
- **It binds to `localhost` by default** (`HOSTNAME` env var). Set it to
  `0.0.0.0` only when something in front of it is doing TLS and access control.

## How requests are authenticated

- **Dashboard and project APIs** — better-auth session cookie, checked in each
  route handler. `middleware.ts` additionally redirects unauthenticated page
  loads to `/login`, but it is a convenience, not the boundary; the handlers are.
- **Agent and CLI APIs** (`/api/agent/*`, `/api/orquesta-cli/*`) — a bearer
  `oat_` token, matched against `AgentToken.tokenHash`.
- **Socket.io connections** — agents present the same token in the handshake;
  dashboards must hold a valid session before joining a project room.
- Some routes are deliberate stubs returning empty data (skills, QA
  instructions, credential vault are not part of OSS). They read nothing and
  write nothing.

## Tokens and secrets

- Agent tokens are stored **hashed** (SHA-256, `AgentToken.tokenHash`); the
  plaintext is shown once at creation and never persisted. Revoking sets
  `revokedAt` and the socket layer rejects it immediately.
- `.env`, `.orquesta.json` and `data/` (the SQLite database) are git-ignored.
  Nothing in this repo ships a real secret.
- User passwords are handled by better-auth; this project does not implement
  its own password storage.

## What it does on the host

The reference agent (`agent/index.js`) spawns PTYs and runs the CLIs you
configure, as the user that started it, with that user's environment and file
access. A backend that drives terminals cannot be sandboxed from them — run it
as a user whose blast radius you accept, not as root.

Prompts are run by the engine the project picked (Claude Code, Codex, Gemini
CLI, OpenCode, Aider, Ollama). The agent passes the prompt as a single argument
with no shell, so prompt text is never interpreted as a command — but the engine
itself can still edit files and run commands, which is its job. Keep in mind:

- **Anyone who can send prompts to a project can make its machine's engine act.**
  Invite members accordingly, and keep `--workdir` pointed at the code you mean
  to expose.
- **Custom engines are opt-in per machine.** A project owner can set an
  arbitrary command, but a machine only runs it if its agent was started with
  `--allow-custom-engine`. Leave it off on machines you share.
- **`--auto-approve`** puts engines in their own accept-edits / full-auto mode.
  Without it they keep their default prompting behaviour.
- **Prompts run on one machine only**: the project's preferred machine if it is
  online, otherwise the first connected one. Revoke a token to take a machine out.
