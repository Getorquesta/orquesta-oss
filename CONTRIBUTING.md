# Contributing

Thanks for helping. Small, focused PRs get merged fastest.

## Setup

```bash
git clone https://github.com/Getorquesta/orquesta-oss.git && cd orquesta-oss
npm install
cp .env.example .env          # set BETTER_AUTH_SECRET: openssl rand -base64 32
npx prisma db push
npm run dev                   # http://localhost:3000
```

Connect a local agent to try prompts end to end:

```bash
ORQUESTA_URL=http://localhost:3000 node agent/index.js --token oat_… --workdir /tmp/sandbox
```

Use a throwaway `--workdir`: engines edit files there.

## Before you open a PR

```bash
npx tsc --noEmit
npm run build
```

CI runs the same, plus a Docker build. For UI changes, add a screenshot to the PR.

## Rules

- All code, comments and UI text in English.
- No new runtime dependencies in `agent/`. It must stay runnable with just `socket.io-client`.
- Never pass prompts or user input through a shell. Use argv arrays (`spawn(cmd, args)`).
- Schema changes go in `prisma/schema.prisma`. Keep them additive where you can, so existing SQLite files keep working with `prisma db push`.

## Good first contributions

**A new engine.** Add it to the catalog in `lib/engines.ts` (name, mark, install
command, model hint) and a launch recipe in `agent/engines.js` (`BINARIES` and a
`case` in `buildCommand`). Use the same id in both files. Test it with a real
prompt and say which version of the CLI you used.

**A new team template.** Add a blueprint to `lib/templates.ts`: agents with a
role, a "does" and "does not" list, starter prompts, and edges saying who may ask
whom and why. It shows up in the Templates gallery automatically.

## Reporting security issues

Not in public issues. See [SECURITY.md](SECURITY.md).
