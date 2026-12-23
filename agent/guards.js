/**
 * Checks on values that arrive over the socket before the agent acts on them.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')

const HOSTED_DOMAIN = 'getorquesta.com'

function isInside(root, target) {
  const rel = path.relative(root, target)
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel))
}

/** `requested` as a real directory inside `workdir` (symlinks resolved); `workdir` when empty. Throws otherwise. */
function resolveDir(workdir, requested) {
  if (requested === undefined || requested === null || requested === '') return workdir
  if (typeof requested !== 'string') throw new Error('Invalid directory')
  let real
  try {
    real = fs.realpathSync(path.resolve(workdir, requested))
    if (!fs.statSync(real).isDirectory()) throw new Error('not a directory')
  } catch {
    throw new Error('Directory not available')
  }
  if (!isInside(fs.realpathSync(workdir), real)) throw new Error('Directory is outside the working directory')
  return real
}

function claudeProjectsRoot() {
  return path.join(os.homedir(), '.claude', 'projects')
}

/** The real path of a Claude transcript: <root>/<project>/<session>.jsonl. Null for anything else. */
function resolveTranscript(file, root = claudeProjectsRoot()) {
  if (typeof file !== 'string' || !file) return null
  try {
    const real = fs.realpathSync(file)
    const realRoot = fs.realpathSync(root)
    if (!isInside(realRoot, real) || !real.endsWith('.jsonl') || !fs.statSync(real).isFile()) return null
    return path.relative(realRoot, real).split(path.sep).length === 2 ? real : null
  } catch {
    return null
  }
}

/** Origin of a hosted Orquesta API; the default when empty. Throws for any other host or for plain http. */
function resolveHostedUrl(apiUrl) {
  if (apiUrl === undefined || apiUrl === null || apiUrl === '') return `https://${HOSTED_DOMAIN}`
  let url
  try { url = new URL(apiUrl) } catch { throw new Error('Invalid hosted URL') }
  const known = url.hostname === HOSTED_DOMAIN || url.hostname.endsWith(`.${HOSTED_DOMAIN}`)
  if (url.protocol !== 'https:' || !known || url.port || url.username || url.password) throw new Error('Hosted URL not allowed')
  return url.origin
}

module.exports = { claudeProjectsRoot, resolveDir, resolveTranscript, resolveHostedUrl }
