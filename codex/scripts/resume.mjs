/**
 * Resume and reporting helpers of the Codex Quota Auto-Resume plugin.
 *
 * Both the background daemon and the MCP server drive the same actions, so
 * they live in one module.
 */

import { spawn, spawnSync } from 'node:child_process'
import { closeSync, existsSync, openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DATA_DIR, formatTime, isProcessAlive, LOCK_FILE, log, resolveCodexBin } from './lib.mjs'

/**
 * Hand a continue message back to a parked Codex thread.
 *
 * `codex queue --resume` works for a live session (the message is delivered
 * into the running thread) and for a closed one (the thread is resumed on the
 * local daemon), so it is the primary mechanism.
 * @param {Record<string, any>} record Parked-task record.
 * @param {Record<string, any>} config Effective plugin configuration.
 * @param {{message?: string}} [options] Optional overrides.
 * @returns {{ok: boolean, attempts: number, error?: string, fallback?: boolean}} Outcome of the attempt.
 */
export function resumeThread(record, config, options = {}) {
  const message = options.message || config.resumeMessage
  const attempts = (record.attempts || 0) + 1
  const cwd = record.cwd && existsSync(record.cwd) ? record.cwd : process.cwd()
  const bin = resolveCodexBin()
  const result = spawnSync(
    bin,
    ['queue', '--thread', record.threadId, '--message', message, '--resume'],
    { cwd, encoding: 'utf8', timeout: 120000, windowsHide: true },
  )
  if (result.status === 0) {
    log('info', `resume message handed to thread ${record.threadId} (attempt ${attempts})`)
    return { ok: true, attempts }
  }
  const detail = String((result.stderr || '') || (result.error && result.error.message) || '')
    .trim()
    .slice(0, 300)
  log('warn', `codex queue failed for thread ${record.threadId}: ${detail}`)
  if (fallbackResume(record, message, cwd)) {
    return { ok: true, attempts, fallback: true }
  }
  return { ok: false, attempts, error: detail }
}

/**
 * Resume a parked thread headlessly with `codex exec resume`.
 * @param {Record<string, any>} record Parked-task record.
 * @param {string} message Continue message.
 * @param {string} cwd Working directory of the thread.
 * @returns {boolean} Whether the headless resume could be started.
 */
function fallbackResume(record, message, cwd) {
  try {
    const bin = resolveCodexBin()
    const logPath = join(DATA_DIR, `resume-${record.threadId}.log`)
    const handle = openSync(logPath, 'a')
    const child = spawn(
      bin,
      ['exec', 'resume', '--skip-git-repo-check', record.threadId, message],
      { cwd, detached: true, stdio: ['ignore', handle, handle], windowsHide: true },
    )
    child.unref()
    closeSync(handle)
    log('info', `started headless resume of thread ${record.threadId} (pid ${child.pid})`)
    return true
  } catch (error) {
    log('error', `headless resume of thread ${record.threadId} failed: ${String(error)}`)
    return false
  }
}

/**
 * Whether the background daemon is currently running.
 * @returns {boolean} Whether a daemon holds the lock file.
 */
export function isDaemonRunning() {
  try {
    if (!existsSync(LOCK_FILE)) return false
    const pid = Number(readFileSync(LOCK_FILE, 'utf8').trim())
    return isProcessAlive(pid)
  } catch {
    return false
  }
}

/**
 * Describe the parked tasks in a human readable way.
 * @param {Record<string, any>} state Plugin state.
 * @param {Record<string, any>} config Effective plugin configuration.
 * @returns {string[]} One line per parked task.
 */
export function describeParked(state, config) {
  const records = Object.values(state.parked || {})
  if (!records.length) return ['No task is waiting for a quota reset.']
  return records
    .slice()
    .sort((left, right) => (left.parkedAt || 0) - (right.parkedAt || 0))
    .map(record => {
      const attempts = record.attempts || 0
      const reason = String(record.reason || '').replace(/\s+/g, ' ').slice(0, 160)
      return (
        `- ${record.threadId} | parked ${formatTime(record.parkedAt)}` +
        ` | attempts ${attempts} | cwd ${record.cwd || '-'} | ${reason}`
      )
    })
}