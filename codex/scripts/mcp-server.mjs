/**
 * MCP server of the Codex Quota Auto-Resume plugin.
 *
 * The server exposes the parked-task list and the resume controls to the
 * agent, and it keeps the background daemon alive while Codex runs.
 */

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DATA_DIR,
  ensureDataDir,
  formatTime,
  log,
  readConfig,
  readState,
  saveSlots,
  writeState,
} from './lib.mjs'
import { nextResetAfterSlots } from './schedule.mjs'
import { describeParked, isDaemonRunning, resumeThread } from './resume.mjs'

const SERVER_NAME = 'quota-autoresume'
const SERVER_VERSION = '1.0.0'
const PLUGIN_ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

const TOOLS = [
  {
    name: 'quota_autoresume_status',
    description:
      'Show the Codex tasks that are parked because the plan quota ran out, the next quota reset time and whether the auto-resume daemon is running.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'quota_autoresume_resume_now',
    description:
      'Resume parked Codex tasks immediately instead of waiting for the next quota reset. Without arguments every parked task is resumed.',
    inputSchema: {
      type: 'object',
      properties: {
        thread_id: { type: 'string', description: 'Optional Codex thread id; every parked task is resumed when omitted.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'quota_autoresume_set_slots',
    description:
      'Change the quota reset windows of the plugin. The slots are local wall-clock times as HH:MM, for example ["00:00", "06:30", "12:00"]. The daemon picks the new windows up on its next poll.',
    inputSchema: {
      type: 'object',
      properties: {
        reset_slots: {
          type: 'array',
          items: { type: 'string', pattern: '^[0-2]\\d:[0-5]\\d$' },
          description: 'Reset windows as HH:MM, for example ["00:00", "06:30"].',
        },
      },
      required: ['reset_slots'],
      additionalProperties: false,
    },
  },
  {
    name: 'quota_autoresume_forget',
    description: 'Forget a parked Codex task so the plugin stops trying to resume it.',
    inputSchema: {
      type: 'object',
      properties: { thread_id: { type: 'string', description: 'Codex thread id to forget.' } },
      required: ['thread_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'quota_autoresume_park',
    description:
      'Park a Codex thread that stopped because the quota ran out, so that it is resumed at the next quota reset.',
    inputSchema: {
      type: 'object',
      properties: {
        thread_id: { type: 'string', description: 'Codex thread id to park.' },
        cwd: { type: 'string', description: 'Working directory of the thread.' },
        reason: { type: 'string', description: 'Failure message that stopped the thread.' },
      },
      required: ['thread_id'],
      additionalProperties: false,
    },
  },
]

/**
 * Start the background daemon when it is not running yet.
 * @returns {boolean} Whether a daemon is running afterwards.
 */
function ensureDaemon() {
  if (isDaemonRunning()) return true
  const script = join(PLUGIN_ROOT, 'scripts', 'daemon.mjs')
  if (!existsSync(script)) return false
  try {
    const child = spawn(process.execPath, [script], {
      detached: true,
      stdio: 'ignore',
      cwd: DATA_DIR,
      windowsHide: true,
    })
    child.unref()
    log('info', `started the quota auto-resume daemon (pid ${child.pid})`)
    return true
  } catch (error) {
    log('error', `cannot start the quota auto-resume daemon: ${String(error)}`)
    return false
  }
}

/**
 * Start the daemon and wait until it holds the lock, so that the status
 * report does not claim that the daemon is stopped right after it started.
 * @returns {boolean} Whether a daemon is running afterwards.
 */
async function ensureDaemonReady() {
  if (!ensureDaemon()) return false
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (isDaemonRunning()) return true
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  return isDaemonRunning()
}

/**
 * Render the current status of the plugin.
 * @returns {string} Human readable report.
 */
function statusReport() {
  const config = readConfig()
  const state = readState()
  const next = nextResetAfterSlots(new Date(), config.resetSlots)
  const lines = [
    'Quota auto-resume',
    `- plugin: ${config.enabled ? 'enabled' : 'disabled'}`,
    `- daemon: ${isDaemonRunning() ? 'running' : 'stopped'}`,
    `- quota reset slots: ${config.resetSlots.join(', ')}`,
    `- next reset: ${next ? formatTime(next.getTime()) : '-'}`,
    `- state file: ${join(DATA_DIR, 'state.json')}`,
    'Parked tasks:',
    ...describeParked(state, config),
  ]
  return lines.join('\n')
}

/**
 * Change the quota reset windows.
 * @param {Record<string, any>} args Tool arguments.
 * @returns {string} Human readable report.
 */
function setSlots(args) {
  const requested = args && Array.isArray(args.reset_slots) ? args.reset_slots : []
  const outcome = saveSlots(requested)
  if (!outcome.ok) {
    return `The reset slots were not changed: ${outcome.reason}.`
  }
  const config = readConfig()
  const next = nextResetAfterSlots(new Date(), config.resetSlots)
  return (
    `The quota reset windows are now ${outcome.slots.join(', ')}.` +
    ` The next reset is at ${next ? formatTime(next.getTime()) : '-'}.`
  )
}

/**
 * Resume parked tasks right now.
 * @param {Record<string, any>} args Tool arguments.
 * @returns {string} Human readable report.
 */
function resumeNow(args) {
  const config = readConfig()
  const state = readState()
  const threadId = args && typeof args.thread_id === 'string' ? args.thread_id.trim() : ''
  const records = Object.values(state.parked).filter(record => !threadId || record.threadId === threadId)
  if (!records.length) {
    return threadId
      ? `No parked task with thread id ${threadId}.`
      : 'No task is waiting for a quota reset.'
  }
  const results = []
  for (const record of records) {
    const outcome = resumeThread(record, config)
    if (outcome.ok) {
      record.attempts = outcome.attempts
      delete state.parked[record.threadId]
      results.push(`- resumed ${record.threadId}${outcome.fallback ? ' (headless)' : ''}`)
    } else {
      record.attempts = outcome.attempts
      results.push(`- failed ${record.threadId}: ${outcome.error || 'unknown error'}`)
    }
  }
  writeState(state)
  return `Resume results:\n${results.join('\n')}`
}

/**
 * Forget one parked task.
 * @param {Record<string, any>} args Tool arguments.
 * @returns {string} Human readable report.
 */
function forgetTask(args) {
  const threadId = args && typeof args.thread_id === 'string' ? args.thread_id.trim() : ''
  if (!threadId) return 'A thread id is required.'
  const state = readState()
  if (!state.parked[threadId]) return `No parked task with thread id ${threadId}.`
  delete state.parked[threadId]
  writeState(state)
  log('info', `forgot the parked thread ${threadId}`)
  return `Forgot the parked task ${threadId}.`
}

/**
 * Park a thread by hand.
 * @param {Record<string, any>} args Tool arguments.
 * @returns {string} Human readable report.
 */
function parkTask(args) {
  const threadId = args && typeof args.thread_id === 'string' ? args.thread_id.trim() : ''
  if (!threadId) return 'A thread id is required.'
  const state = readState()
  state.parked[threadId] = {
    threadId,
    cwd: (args && typeof args.cwd === 'string' && args.cwd) || '',
    path: '',
    parkedAt: Date.now(),
    updatedAt: Date.now(),
    attempts: 0,
    reason: (args && typeof args.reason === 'string' && args.reason) || 'parked by hand',
  }
  writeState(state)
  log('info', `parked the thread ${threadId} by hand`)
  ensureDaemon()
  return `Parked the task ${threadId}; it is resumed at the next quota reset.`
}

/**
 * Run one MCP tool.
 * @param {Record<string, any>} params Tool call parameters.
 * @returns {Promise<Record<string, any>>} The tool result.
 */
async function callTool(params) {
  const name = params && params.name
  const args = (params && params.arguments) || {}
  switch (name) {
    case 'quota_autoresume_status':
      await ensureDaemonReady()
      return text(statusReport())
    case 'quota_autoresume_resume_now':
      await ensureDaemonReady()
      return text(resumeNow(args))
    case 'quota_autoresume_set_slots':
      return text(setSlots(args))
    case 'quota_autoresume_forget':
      return text(forgetTask(args))
    case 'quota_autoresume_park':
      return text(parkTask(args))
    default:
      throw new Error(`unknown tool: ${name}`)
  }
}

/**
 * Wrap a text into an MCP tool result.
 * @param {string} value Text to return.
 * @returns {Record<string, any>} The tool result.
 */
function text(value) {
  return { content: [{ type: 'text', text: value }] }
}

/**
 * Dispatch one JSON-RPC request.
 * @param {Record<string, any>} message JSON-RPC message.
 * @returns {Promise<void>} Resolves once the answer was written.
 */
async function dispatch(message) {
  const { id, method, params } = message
  if (id === undefined || id === null) return
  try {
    let result
    switch (method) {
      case 'initialize':
        result = {
          protocolVersion: (params && params.protocolVersion) || '2024-11-05',
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
        }
        break
      case 'ping':
        result = {}
        break
      case 'tools/list':
        result = { tools: TOOLS }
        break
      case 'tools/call':
        result = await callTool(params || {})
        break
      case 'resources/list':
        result = { resources: [] }
        break
      case 'prompts/list':
        result = { prompts: [] }
        break
      default:
        throw new Error(`unsupported method: ${method}`)
    }
    write({ jsonrpc: '2.0', id, result })
  } catch (error) {
    write({
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: String((error && error.message) || error) },
    })
  }
}

/**
 * Write one JSON-RPC message to stdout.
 * @param {Record<string, any>} message Message to write.
 * @returns {void}
 */
function write(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`)
}

ensureDataDir()
ensureDaemon()

const pending = new Set()
const lines = createInterface({ input: process.stdin })
lines.on('line', line => {
  const trimmed = line.trim()
  if (!trimmed) return
  let message
  try {
    message = JSON.parse(trimmed)
  } catch {
    return
  }
  // The answer must be written before the process is allowed to exit, so the
  // pending call is tracked until it settles.
  const running = dispatch(message)
  pending.add(running)
  void running.finally(() => pending.delete(running))
})
lines.on('close', () => {
  Promise.allSettled([...pending]).then(() => process.exit(0))
})