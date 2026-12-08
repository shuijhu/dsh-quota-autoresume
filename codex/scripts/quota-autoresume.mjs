/**
 * Command line helper of the Codex Quota Auto-Resume plugin.
 *
 * Usage:
 *   node scripts/quota-autoresume.mjs status
 *   node scripts/quota-autoresume.mjs resume-now [thread-id]
 *   node scripts/quota-autoresume.mjs set-slots <HH:MM> [HH:MM ...]
 *   node scripts/quota-autoresume.mjs forget <thread-id>
 *   node scripts/quota-autoresume.mjs park <thread-id> [reason]
 *   node scripts/quota-autoresume.mjs daemon
 */

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DATA_DIR, ensureDataDir, formatTime, log, readConfig, readState, saveSlots, writeState } from './lib.mjs'
import { nextResetAfterSlots } from './schedule.mjs'
import { describeParked, isDaemonRunning, resumeThread } from './resume.mjs'

const PLUGIN_ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

/**
 * Print the current status.
 * @returns {void}
 */
function status() {
  const config = readConfig()
  const state = readState()
  const next = nextResetAfterSlots(new Date(), config.resetSlots)
  console.log('Quota auto-resume')
  console.log(`- plugin: ${config.enabled ? 'enabled' : 'disabled'}`)
  console.log(`- daemon: ${isDaemonRunning() ? 'running' : 'stopped'}`)
  console.log(`- quota reset slots: ${config.resetSlots.join(', ')}`)
  console.log(`- next reset: ${next ? formatTime(next.getTime()) : '-'}`)
  console.log('Parked tasks:')
  for (const line of describeParked(state, config)) console.log(line)
}

/**
 * Change the quota reset windows.
 * @param {string[]} args Command arguments: the `HH:MM` slots.
 * @returns {void}
 */
function setSlots(args) {
  if (!args.length) {
    console.log('Usage: quota-autoresume set-slots <HH:MM> [HH:MM ...]')
    return
  }
  const outcome = saveSlots(args)
  if (!outcome.ok) {
    console.log(`The reset slots were not changed: ${outcome.reason}.`)
    return
  }
  const config = readConfig()
  const next = nextResetAfterSlots(new Date(), config.resetSlots)
  console.log(`The quota reset windows are now ${outcome.slots.join(', ')}.`)
  console.log(`The next reset is at ${next ? formatTime(next.getTime()) : '-'}.`)
}

/**
 * Resume parked tasks right now.
 * @param {string[]} args Command arguments.
 * @returns {void}
 */
function resumeNow(args) {
  const config = readConfig()
  const state = readState()
  const threadId = args[0] || ''
  const records = Object.values(state.parked).filter(record => !threadId || record.threadId === threadId)
  if (!records.length) {
    console.log(threadId ? `No parked task with thread id ${threadId}.` : 'No task is waiting for a quota reset.')
    return
  }
  for (const record of records) {
    const outcome = resumeThread(record, config)
    record.attempts = outcome.attempts
    if (outcome.ok) {
      delete state.parked[record.threadId]
      console.log(`- resumed ${record.threadId}${outcome.fallback ? ' (headless)' : ''}`)
    } else {
      console.log(`- failed ${record.threadId}: ${outcome.error || 'unknown error'}`)
    }
  }
  writeState(state)
}

/**
 * Forget one parked task.
 * @param {string[]} args Command arguments.
 * @returns {void}
 */
function forget(args) {
  const threadId = args[0] || ''
  if (!threadId) {
    console.log('Usage: quota-autoresume forget <thread-id>')
    return
  }
  const state = readState()
  if (!state.parked[threadId]) {
    console.log(`No parked task with thread id ${threadId}.`)
    return
  }
  delete state.parked[threadId]
  writeState(state)
  console.log(`Forgot the parked task ${threadId}.`)
}

/**
 * Park a thread by hand.
 * @param {string[]} args Command arguments.
 * @returns {void}
 */
function park(args) {
  const threadId = args[0] || ''
  if (!threadId) {
    console.log('Usage: quota-autoresume park <thread-id> [reason]')
    return
  }
  const state = readState()
  state.parked[threadId] = {
    threadId,
    cwd: process.cwd(),
    path: '',
    parkedAt: Date.now(),
    updatedAt: Date.now(),
    attempts: 0,
    reason: args.slice(1).join(' ') || 'parked by hand',
  }
  writeState(state)
  console.log(`Parked the task ${threadId}.`)
}

/**
 * Run the background daemon in the foreground.
 * @returns {void}
 */
function daemon() {
  const script = join(PLUGIN_ROOT, 'scripts', 'daemon.mjs')
  if (!existsSync(script)) {
    console.log('The daemon script is missing.')
    return
  }
  const child = spawn(process.execPath, [script], { stdio: 'inherit', cwd: DATA_DIR, windowsHide: true })
  child.on('exit', code => process.exit(code ?? 0))
}

ensureDataDir()
const [command = 'status', ...rest] = process.argv.slice(2)
switch (command) {
  case 'status':
    status()
    break
  case 'resume-now':
    resumeNow(rest)
    break
  case 'set-slots':
    setSlots(rest)
    break
  case 'forget':
    forget(rest)
    break
  case 'park':
    park(rest)
    break
  case 'daemon':
    daemon()
    break
  default:
    console.log('Usage: quota-autoresume <status|resume-now|set-slots|forget|park|daemon>')
    process.exitCode = 1
}