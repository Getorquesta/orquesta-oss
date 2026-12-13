// Engine launch recipes for the reference agent.
//
// The dashboard lets each project pick an engine (lib/engines.ts holds the
// catalog); the server sends that choice with every `execute`, and this file
// turns it into a command line. Arguments are passed as argv — no shell — so a
// prompt can never be interpreted as shell syntax.
//
// Ids must match lib/engines.ts.

const fs = require('fs')
const path = require('path')

// Binary per engine, overridable with an env var (e.g. CODEX_PATH=/opt/codex).
const BINARIES = {
  claude: ['CLAUDE_PATH', 'claude'],
  codex: ['CODEX_PATH', 'codex'],
  gemini: ['GEMINI_PATH', 'gemini'],
  opencode: ['OPENCODE_PATH', 'opencode'],
  aider: ['AIDER_PATH', 'aider'],
  ollama: ['OLLAMA_PATH', 'ollama'],
}

function binaryFor(id) {
  const entry = BINARIES[id]
  if (!entry) return null
  return process.env[entry[0]] || entry[1]
}

/** Is `bin` runnable — an absolute path that exists, or a name found on PATH? */
function isOnPath(bin) {
  if (!bin) return false
  const exts = process.platform === 'win32' ? ['', '.exe', '.cmd', '.bat'] : ['']
  const candidates = path.isAbsolute(bin)
    ? [bin]
    : (process.env.PATH || '').split(path.delimiter).filter(Boolean).map((d) => path.join(d, bin))
  for (const c of candidates) {
    for (const ext of exts) {
      try {
        fs.accessSync(c + ext, fs.constants.X_OK)
        return true
      } catch { /* keep looking */ }
    }
  }
  return false
}

/** Engine ids this machine can run right now. */
function detectEngines({ allowCustom } = {}) {
  const found = Object.keys(BINARIES).filter((id) => isOnPath(binaryFor(id)))
  if (allowCustom) found.push('custom')
  return found
}

/** Split a command template into argv, honouring quotes. Mirrors lib/engines.ts. */
function splitCommand(template) {
  const out = []
  let cur = ''
  let quote = null
  let started = false
  for (const ch of String(template).trim()) {
    if (quote) {
      if (ch === quote) quote = null
      else cur += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
      started = true
    } else if (/\s/.test(ch)) {
      if (started || cur) { out.push(cur); cur = ''; started = false }
    } else {
      cur += ch
    }
  }
  if (started || cur) out.push(cur)
  return out
}

/**
 * Build the command for one prompt.
 *   engine: { id, model, command } as sent by the server (may be missing on old servers)
 *   opts:   { allowCustom, autoApprove }
 * Returns { command, args, streamJson, label } or throws with a message meant for the user.
 */
function buildCommand(engine, prompt, opts = {}) {
  const id = (engine && engine.id) || process.env.ORQUESTA_ENGINE || 'claude'
  const model = engine && engine.model ? String(engine.model) : null
  const auto = !!opts.autoApprove

  switch (id) {
    case 'claude':
      return {
        label: 'Claude Code',
        command: binaryFor('claude'),
        args: [
          '--print', '--verbose', '--output-format', 'stream-json',
          ...(model ? ['--model', model] : []),
          ...(auto ? ['--permission-mode', 'acceptEdits'] : []),
          '-p', prompt,
        ],
        streamJson: true,
      }
    case 'codex':
      return {
        label: 'Codex CLI',
        command: binaryFor('codex'),
        args: ['exec', ...(model ? ['-m', model] : []), ...(auto ? ['--full-auto'] : []), prompt],
      }
    case 'gemini':
      return {
        label: 'Gemini CLI',
        command: binaryFor('gemini'),
        args: [...(model ? ['-m', model] : []), ...(auto ? ['--yolo'] : []), '-p', prompt],
      }
    case 'opencode':
      return {
        label: 'OpenCode',
        command: binaryFor('opencode'),
        args: ['run', ...(model ? ['-m', model] : []), prompt],
      }
    case 'aider':
      return {
        label: 'Aider',
        command: binaryFor('aider'),
        // aider would otherwise stop and ask; --message makes it exit when done
        args: ['--yes-always', '--no-pretty', ...(model ? ['--model', model] : []), '--message', prompt],
      }
    case 'ollama':
      if (!model) throw new Error('Ollama needs a model — set one in the project\'s Runtime tab')
      return { label: `Ollama (${model})`, command: binaryFor('ollama'), args: ['run', model, prompt] }
    case 'custom': {
      if (!opts.allowCustom) {
        throw new Error('This project uses a custom engine, but this machine does not allow it. Restart the agent with --allow-custom-engine to permit it.')
      }
      const argv = splitCommand(engine && engine.command ? engine.command : '')
      if (argv.length === 0 || !argv.some((a) => a.includes('{prompt}'))) {
        throw new Error('The custom engine command is empty or has no {prompt} placeholder')
      }
      const [command, ...args] = argv.map((a) => a.split('{prompt}').join(prompt))
      return { label: `Custom (${path.basename(command)})`, command, args }
    }
    default:
      throw new Error(`Unknown engine "${id}" — update the agent (git pull) to get it`)
  }
}

const INSTALL_HINTS = {
  claude: 'npm install -g @anthropic-ai/claude-code',
  codex: 'npm install -g @openai/codex',
  gemini: 'npm install -g @google/gemini-cli',
  opencode: 'npm install -g opencode-ai',
  aider: 'python -m pip install aider-install && aider-install',
  ollama: 'curl -fsSL https://ollama.com/install.sh | sh',
}

module.exports = { buildCommand, detectEngines, splitCommand, INSTALL_HINTS, BINARIES }
