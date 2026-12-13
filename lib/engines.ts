// Engines — the program an agent runs a prompt with.
//
// Orquesta is not tied to one CLI: a project picks its engine, and the agent on
// the chosen machine launches it. This file is the catalog the dashboard shows
// and the server validates against. The agent keeps the matching launch recipes
// in agent/engines.js (it is plain Node with no build step, so the two lists
// are kept in step by hand: ids must match).
//
// Pure data, safe to import from client components.

export type EngineKind = 'agent' | 'chat' | 'custom'

export interface EngineInfo {
  id: string
  name: string
  vendor: string
  /** agent: edits files and runs tools. chat: answers only. custom: your own command. */
  kind: EngineKind
  /** Short monogram for the badge. */
  mark: string
  /** Badge tint (tailwind color stem). */
  tint: 'orange' | 'sky' | 'violet' | 'emerald' | 'amber' | 'zinc' | 'rose'
  summary: string
  install: string
  /** Placeholder for the model field; undefined = the engine takes no model. */
  modelHint?: string
}

export const ENGINES: EngineInfo[] = [
  {
    id: 'claude', name: 'Claude Code', vendor: 'Anthropic', kind: 'agent', mark: 'CC', tint: 'orange',
    summary: 'Full coding agent with tools, streaming logs and cost tracking.',
    install: 'npm install -g @anthropic-ai/claude-code',
    modelHint: 'e.g. opus, sonnet',
  },
  {
    id: 'codex', name: 'Codex CLI', vendor: 'OpenAI', kind: 'agent', mark: 'CX', tint: 'sky',
    summary: 'OpenAI’s coding agent, run headless with `codex exec`.',
    install: 'npm install -g @openai/codex',
    modelHint: 'e.g. gpt-5-codex',
  },
  {
    id: 'gemini', name: 'Gemini CLI', vendor: 'Google', kind: 'agent', mark: 'GM', tint: 'violet',
    summary: 'Google’s open-source terminal agent, non-interactive with `-p`.',
    install: 'npm install -g @google/gemini-cli',
    modelHint: 'e.g. gemini-2.5-pro',
  },
  {
    id: 'opencode', name: 'OpenCode', vendor: 'SST', kind: 'agent', mark: 'OC', tint: 'emerald',
    summary: 'Open-source agent that speaks to any provider, via `opencode run`.',
    install: 'npm install -g opencode-ai',
    modelHint: 'provider/model, e.g. anthropic/claude-sonnet-4',
  },
  {
    id: 'aider', name: 'Aider', vendor: 'Open source', kind: 'agent', mark: 'AI', tint: 'amber',
    summary: 'Pair-programming agent that commits as it goes; bring any model.',
    install: 'python -m pip install aider-install && aider-install',
    modelHint: 'e.g. sonnet, deepseek, ollama_chat/qwen2.5-coder',
  },
  {
    id: 'ollama', name: 'Ollama', vendor: 'Local LLM', kind: 'chat', mark: 'OL', tint: 'zinc',
    summary: 'Any local model, fully offline. Answers only — it does not edit files.',
    install: 'curl -fsSL https://ollama.com/install.sh | sh',
    modelHint: 'required, e.g. llama3.1, qwen2.5-coder',
  },
  {
    id: 'custom', name: 'Custom command', vendor: 'Anything', kind: 'custom', mark: '>_', tint: 'rose',
    summary: 'Any CLI that takes a prompt. The machine must opt in to run it.',
    install: 'Start the agent with --allow-custom-engine',
  },
]

export const DEFAULT_ENGINE = 'claude'

export function getEngine(id: string | null | undefined): EngineInfo {
  return ENGINES.find((e) => e.id === id) ?? ENGINES[0]
}

export const MAX_ENGINE_MODEL = 120
export const MAX_ENGINE_COMMAND = 500

/** Split a custom command template into argv, honouring "double" and 'single' quotes. No shell is involved. */
export function splitCommand(template: string): string[] {
  const out: string[] = []
  let cur = ''
  let quote: '"' | "'" | null = null
  let started = false
  for (const ch of template.trim()) {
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

/** Problems with a runtime choice, or null when it is valid. */
export function validateRuntime(r: { engine: string; engineModel?: string | null; engineCommand?: string | null }): string | null {
  if (!ENGINES.some((e) => e.id === r.engine)) return `unknown engine "${r.engine}"`
  if (r.engineModel && r.engineModel.length > MAX_ENGINE_MODEL) return `model is limited to ${MAX_ENGINE_MODEL} characters`
  if (r.engine === 'ollama' && !r.engineModel?.trim()) return 'Ollama needs a model name'
  if (r.engine === 'custom') {
    const cmd = r.engineCommand?.trim() ?? ''
    if (!cmd) return 'a custom engine needs a command'
    if (cmd.length > MAX_ENGINE_COMMAND) return `command is limited to ${MAX_ENGINE_COMMAND} characters`
    if (!cmd.includes('{prompt}')) return 'the command must contain {prompt} where the prompt goes'
  }
  return null
}
