/**
 * Background daemon of the Codex Quota Auto-Resume plugin.
 *
 * The daemon watches the Codex rollout files for turns that died because the
 * plan quota ran out, parks those threads and hands them a short "continue"
 * message at the next quota reset boundary.
 *
 * It keeps running across Codex restarts, so a task that was parked while
 * Codex was closed is resumed as soon as the daemon starts again.
 */

import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  LOCK_FILE,
  SESSIONS_DIR,
  compilePatterns,
  ensureDataDir,
  isProcessAlive,
  isQuotaText,
  log,
  readConfig,
  readScan,
  readState,
  writeScan,
  writeState,
} from './lib.mjs'
import { nextResetAfterSlots } from './schedule.mjs'
import { resumeThread } from './resume.mjs'

/** Only rollouts touched in this window are inspected. */
const RECENT_WINDOW_MS = 10 * 60 * 1000

/** Thread ids look like UUIDs. */
const THREAD_ID_PATTERN = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i

let config = readConfig()
let patterns = compilePatterns(config)
let scan = readScan()

/**
 * Take the daemon lock, unless another daemon already holds it.
 * @returns {boolean} Whether this process owns the lock.
 */
function acquireLock() {
  ensureDataDir()
  if (existsSync(LOCK_FILE)) {
    try {
      const pid = Number(readFileSync(LOCK_FILE, 'utf8').trim())
      if (pid && pid !== process.pid && isProcessAlive(pid)) {
        log('info', `another daemon is already running (pid ${pid}); exiting`)
        return false
      }
    } catch {
      // A broken lock file is treated as a stale one.
    }
  }
  try {
    writeFileSync(LOCK_FILE, String(process.pid), 'utf8')
  } catch (error) {
    log('error', `cannot write the lock file: ${String(error)}`)
    return false
  }
  return true
}

/**
 * Remove the lock file when the daemon shuts down.
 * @returns {void}
 */
function releaseLock() {
  try {
    const pid = Number(readFileSync(LOCK_FILE, 'utf8').trim())
    if (!pid || pid === process.pid) {
      if (existsSync(LOCK_FILE)) unlinkSync(LOCK_FILE)
    }
  } catch {
    // Nothing else to do while shutting down.
  }
}

/**
 * List every Codex rollout file.
 * @returns {string[]} Absolute file paths.
 */
function listRolloutFiles() {
  const files = []
  const walk = (dir, depth) => {
    if (depth > 4) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full, depth + 1)
      else if (entry.isFile() && entry.name.startsWith('rollout-') && entry.name.endsWith('.jsonl')) {
        files.push(full)
      }
    }
  }
  walk(SESSIONS_DIR, 0)
  return files
}

/**
 * Read a byte range of a file.
 * @param {string} path File path.
 * @param {number} offset First byte.
 * @param {number} size Last byte.
 * @returns {Buffer} The bytes that were read.
 */
function readChunk(path, offset, size) {
  const length = size - offset
  if (length <= 0) return Buffer.alloc(0)
  const buffer = Buffer.alloc(length)
  const handle = openSync(path, 'r')
  try {
    readSync(handle, buffer, 0, length, offset)
  } finally {
    closeSync(handle)
  }
  return buffer
}

/**
 * Read the session metadata of a rollout file.
 * @param {string} path Rollout file path.
 * @returns {Record<string, any>} The session metadata.
 */
function readMeta(path) {
  try {
    const handle = openSync(path, 'r')
    const buffer = Buffer.alloc(32768)
    let read = 0
    try {
      read = readSync(handle, buffer, 0, buffer.length, 0)
    } finally {
      closeSync(handle)
    }
    const line = buffer.slice(0, read).toString('utf8').split('\n')[0]
    const parsed = JSON.parse(line)
    if (parsed && parsed.type === 'session_meta' && parsed.payload) return parsed.payload
  } catch {
    // A rollout without readable metadata is skipped.
  }
  return {}
}

/**
 * Extract the thread id from a rollout file name.
 * @param {string} path Rollout file path.
 * @returns {string} The thread id or an empty string.
 */
function threadIdFromPath(path) {
  const match = THREAD_ID_PATTERN.exec(path)
  return match ? match[1] : ''
}

/**
 * Extract the failure message of a rollout event.
 * @param {Record<string, any>} payload Event payload.
 * @returns {string | null} The failure message or null.
 */
function extractErrorMessage(payload) {
  if (payload.type === 'task_complete' || payload.type === 'turn_complete') {
    const error = payload.error
    if (!error || typeof error !== 'object') return null
    const text = [error.message, error.codex_error_info, error.code].filter(Boolean).join(' | ')
    return text.trim() || null
  }
  if (payload.type === 'error' || payload.type === 'stream_error') {
    const text = [payload.message, payload.details, payload.additional_details].filter(Boolean).join(' | ')
    return text.trim() || null
  }
  return null
}

/**
 * Park a thread that stopped because of the quota.
 * @param {string} threadId Codex thread id.
 * @param {string} cwd Working directory of the thread.
 * @param {string} reason Failure message.
 * @param {string} path Rollout file path.
 * @returns {void}
 */
function park(threadId, cwd, reason, path) {
  if (!threadId) return
  const state = readState()
  const existing = state.parked[threadId]
  if (existing) {
    existing.reason = String(reason).slice(0, 500)
    existing.updatedAt = Date.now()
    writeState(state)
    return
  }
  state.parked[threadId] = {
    threadId,
    cwd: cwd || '',
    path: path || '',
    parkedAt: Date.now(),
    updatedAt: Date.now(),
    attempts: 0,
    reason: String(reason).slice(0, 500),
  }
  writeState(state)
  log('info', `parked thread ${threadId}: ${String(reason).slice(0, 200)}`)
}

/**
 * Inspect every rollout that changed recently and park quota failures.
 * @returns {void}
 */
function scanRollouts() {
  const now = Date.now()
  for (const path of listRolloutFiles()) {
    let stats
    try {
      stats = statSync(path)
    } catch {
      continue
    }
    if (now - stats.mtimeMs > RECENT_WINDOW_MS) continue
    const previous = scan[path]
    let offset = previous && typeof previous.offset === 'number' ? previous.offset : 0
    if (stats.size < offset) offset = 0
    if (stats.size === offset) continue
    const text = readChunk(path, offset, stats.size).toString('utf8')
    const lastBreak = text.lastIndexOf('\n')
    if (lastBreak < 0) continue
    const complete = text.slice(0, lastBreak + 1)
    scan[path] = {
      offset: offset + Buffer.byteLength(complete, 'utf8'),
      mtimeMs: stats.mtimeMs,
    }
    for (const line of complete.split('\n')) {
      if (!line.trim()) continue
      let event
      try {
        event = JSON.parse(line)
      } catch {
        continue
      }
      handleEvent(event, path)
    }
  }
  pruneScanned()
}

/**
 * Route one rollout event.
 * @param {Record<string, any>} event Rollout event.
 * @param {string} path Rollout file path.
 * @returns {void}
 */
function handleEvent(event, path) {
  if (!event || event.type !== 'event_msg') return
  const payload = event.payload
  if (!payload || typeof payload !== 'object') return
  const message = extractErrorMessage(payload)
  if (!message) return
  if (!config.detectAllErrors && !isQuotaText(message, patterns)) return
  const meta = readMeta(path)
  const threadId = meta.id || meta.session_id || threadIdFromPath(path)
  park(threadId, meta.cwd || '', message, path)
}

/**
 * Drop scan offsets of rollouts that are long gone.
 * @returns {void}
 */
function pruneScanned() {
  const entries = Object.entries(scan)
  if (entries.length < 200) return
  const keep = entries
    .sort((left, right) => (right[1]?.mtimeMs || 0) - (left[1]?.mtimeMs || 0))
    .slice(0, 100)
  scan = Object.fromEntries(keep)
}

/**
 * Resume every parked task whose reset boundary has passed.
 * @returns {Promise<void>} Resolves once every due task was handled.
 */
async function checkResumes() {
  const now = Date.now()
  const state = readState()
  let changed = false
  for (const record of Object.values({ ...state.parked })) {
    const boundary = nextResetAfterSlots(new Date(record.parkedAt || now), config.resetSlots)
    if (!boundary || now < boundary.getTime()) continue
    if (config.maxAttempts > 0 && (record.attempts || 0) >= config.maxAttempts) {
      continue
    }
    const outcome = resumeThread(record, config)
    changed = true
    if (outcome.ok) {
      record.attempts = outcome.attempts
      delete state.parked[record.threadId]
    } else {
      record.attempts = outcome.attempts
    }
  }
  if (changed) writeState(state)
}

/**
 * Run one poll cycle.
 * @returns {Promise<void>} Resolves once the cycle finished.
 */
async function tick() {
  try {
    scanRollouts()
    await checkResumes()
  } catch (error) {
    log('error', `poll cycle failed: ${String(error)}`)
  } finally {
    writeScan(scan)
  }
}

/**
 * Start the daemon loop.
 * @returns {Promise<void>} Resolves when the daemon stops.
 */
async function main() {
  ensureDataDir()
  if (!acquireLock()) return
  const fresh = readConfig()
  if (!fresh.enabled) {
    log('info', 'the plugin is disabled by configuration; the daemon exits')
    return
  }
  config = fresh
  patterns = compilePatterns(config)
  log('info', `daemon started (pid ${process.pid}); reset slots ${config.resetSlots.join(',')}`)
  process.on('SIGINT', () => {
    releaseLock()
    process.exit(0)
  })
  process.on('SIGTERM', () => {
    releaseLock()
    process.exit(0)
  })
  await tick()
  setInterval(async () => {
    const latest = readConfig()
    if (JSON.stringify(latest) !== JSON.stringify(config)) {
      config = latest
      patterns = compilePatterns(config)
      log('info', 'configuration reloaded')
    }
    await tick()
  }, config.pollIntervalSec * 1000)
}

await main()