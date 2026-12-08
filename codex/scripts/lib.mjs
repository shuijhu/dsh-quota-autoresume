/**
 * Shared helpers of the Codex Quota Auto-Resume plugin.
 *
 * Configuration, state and logs live under `$CODEX_HOME/quota-autoresume`, so
 * reinstalling or upgrading the plugin never loses the list of parked tasks.
 */

import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isQuotaFailure, normalizeSlots, slotsFromHours } from './schedule.mjs'

/** Codex home directory. */
export const CODEX_HOME = process.env.CODEX_HOME || join(homedir(), '.codex')

/** Directory that holds the runtime state of this plugin. */
export const DATA_DIR = join(CODEX_HOME, 'quota-autoresume')

/** Parked-task list and rollout scan offsets. */
export const STATE_FILE = join(DATA_DIR, 'state.json')

/** Scan offsets of the rollout files, kept apart from the parked tasks. */
export const SCAN_FILE = join(DATA_DIR, 'scan.json')

/** User overrides of the plugin configuration. */
export const CONFIG_FILE = join(DATA_DIR, 'config.json')

/** Append-only log of everything the plugin did. */
export const LOG_FILE = join(DATA_DIR, 'quota-autoresume.log')

/** Lock file that keeps a single daemon running. */
export const LOCK_FILE = join(DATA_DIR, 'daemon.lock')

/** Directory that holds the Codex rollout files. */
export const SESSIONS_DIR = join(CODEX_HOME, 'sessions')

/** Defaults of every supported option. */
export const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  resetSlots: ['00:00', '05:00', '10:00', '15:00', '20:00'],
  resetHours: [5, 10, 15, 20, 24],
  resumeMessage:
    '套餐额度已重置。请继续之前因额度耗尽而中断的任务，从中断处接着做，不要重复已完成的部分；如果任务其实已经完成，只需说明结论。',
  detectAllErrors: false,
  maxAttempts: 0,
  pollIntervalSec: 15,
  quotaPatterns: [
    'rate[\\s_-]?limit',
    'too many requests',
    '429',
    'payment required',
    'quota',
    'insufficient',
    'out of credits',
    'exceeded your current quota',
    '余额不足',
    '额度不足',
    '额度已用尽',
    '额度耗尽',
    '配额',
    '限流',
    '限速',
    '超出.{0,8}限制',
    '请求过于频繁',
    '访问过于频繁',
  ],
})

/**
 * Create the data directory when it is missing.
 * @returns {void}
 */
export function ensureDataDir() {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true })
}

/**
 * Read a JSON file, falling back when it is missing or broken.
 * @param {string} file File path.
 * @param {unknown} fallback Value used when the file cannot be read.
 * @returns {unknown} The parsed value or the fallback.
 */
export function readJson(file, fallback) {
  try {
    const raw = readFileSync(file, 'utf8')
    if (!raw.trim()) return fallback
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

/**
 * Write a JSON file atomically.
 * @param {string} file File path.
 * @param {unknown} value Value to serialize.
 * @returns {void}
 */
export function writeJson(file, value) {
  ensureDataDir()
  const temporary = `${file}.tmp`
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  renameSync(temporary, file)
}

/**
 * Normalize the configured reset hours into sorted, unique, valid hours.
 * @param {unknown} raw Configured value.
 * @returns {number[]} Effective reset hours.
 */
export function normalizeHours(raw) {
  const source = Array.isArray(raw) ? raw : DEFAULT_CONFIG.resetHours
  const hours = []
  for (const entry of source) {
    const hour = Number(entry)
    if (!Number.isInteger(hour) || hour < 0 || hour > 24) continue
    if (!hours.includes(hour)) hours.push(hour)
  }
  if (!hours.length) return [...DEFAULT_CONFIG.resetHours]
  return hours.sort((left, right) => left - right)
}

/**
 * Resolve the effective reset slots.
 *
 * `resetSlots` wins when it holds at least one usable `HH:MM` entry; otherwise
 * the legacy `resetHours` option is converted into slots, so an existing
 * configuration keeps working unchanged.
 *
 * @param {Record<string, unknown>} config Configuration with defaults applied.
 * @returns {string[]} Effective `HH:MM` slots in clock order.
 */
export function resolveSlots(config) {
  const configured = normalizeSlots(config?.resetSlots)
  const source = configured.length
    ? configured
    : slotsFromHours(normalizeHours(config?.resetHours))
  return [...source].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
}

/**
 * Write the effective reset slots into the plugin configuration file.
 *
 * The change is picked up by the daemon on its next poll, so a new reset
 * window applies without restarting the daemon.
 *
 * @param {readonly string[]} slots Requested `HH:MM` slots.
 * @returns {{ok: boolean, slots?: string[], reason?: string}} Outcome.
 */
export function saveSlots(slots) {
  const normalized = normalizeSlots(slots)
  if (!normalized.length) {
    return { ok: false, reason: 'invalid reset slots: at least one HH:MM entry is required' }
  }
  const stored = readJson(CONFIG_FILE, {}) || {}
  const config = { ...DEFAULT_CONFIG, ...stored, resetSlots: normalized }
  writeJson(CONFIG_FILE, config)
  log('info', `reset slots updated to ${normalized.join(',')}`)
  return { ok: true, slots: normalized }
}

/**
 * Read the effective plugin configuration.
 * @returns {Record<string, unknown>} Configuration with defaults applied.
 */
export function readConfig() {
  const stored = readJson(CONFIG_FILE, {}) || {}
  const config = { ...DEFAULT_CONFIG, ...stored }
  config.enabled = config.enabled !== false
  config.detectAllErrors = config.detectAllErrors === true
  config.resetHours = normalizeHours(config.resetHours)
  config.resetSlots = resolveSlots(config)
  config.resumeMessage = String(config.resumeMessage || DEFAULT_CONFIG.resumeMessage)
  config.maxAttempts = Number(config.maxAttempts) > 0 ? Math.floor(Number(config.maxAttempts)) : 0
  config.pollIntervalSec = Math.max(5, Number(config.pollIntervalSec) || DEFAULT_CONFIG.pollIntervalSec)
  config.quotaPatterns =
    Array.isArray(config.quotaPatterns) && config.quotaPatterns.length
      ? config.quotaPatterns
      : [...DEFAULT_CONFIG.quotaPatterns]
  return config
}

/**
 * Read the persisted plugin state.
 * @returns {{version: number, updatedAt: number, parked: Record<string, unknown>, scanned: Record<string, unknown>}} The state.
 */
export function readState() {
  const stored = readJson(STATE_FILE, null)
  const parked = stored && typeof stored === 'object' && stored.parked && typeof stored.parked === 'object'
    ? stored.parked
    : {}
  return { version: 1, updatedAt: Date.now(), parked }
}

/**
 * Persist the plugin state.
 * @param {Record<string, unknown>} state State to persist.
 * @returns {void}
 */
export function writeState(state) {
  state.updatedAt = Date.now()
  writeJson(STATE_FILE, state)
}

/**
 * Read the persisted scan offsets.
 * @returns {Record<string, unknown>} Scan offsets per rollout file.
 */
export function readScan() {
  const scan = readJson(SCAN_FILE, null)
  return scan && typeof scan === 'object' ? scan : {}
}

/**
 * Persist the scan offsets.
 * @param {Record<string, unknown>} scan Scan offsets per rollout file.
 * @returns {void}
 */
export function writeScan(scan) {
  writeJson(SCAN_FILE, scan)
}

/**
 * Append one line to the plugin log.
 * @param {string} level Log level.
 * @param {string} message Message to log.
 * @returns {void}
 */
export function log(level, message) {
  try {
    ensureDataDir()
    appendFileSync(LOG_FILE, `${new Date().toISOString()} [${level}] ${message}\n`, 'utf8')
  } catch {
    // Logging must never break the plugin.
  }
}

/**
 * Compile the configured quota patterns.
 * @param {Record<string, unknown>} config Effective configuration.
 * @returns {RegExp[]} Compiled patterns.
 */
export function compilePatterns(config) {
  const patterns = []
  for (const entry of config.quotaPatterns) {
    if (entry instanceof RegExp) {
      patterns.push(entry)
      continue
    }
    if (typeof entry !== 'string' || !entry.trim()) continue
    try {
      patterns.push(new RegExp(entry, 'i'))
    } catch {
      // An unusable pattern must never stop the plugin from loading.
    }
  }
  if (patterns.length) return patterns
  return DEFAULT_CONFIG.quotaPatterns.map(entry => new RegExp(entry, 'i'))
}

/**
 * Whether a failure text looks like an exhausted plan quota.
 * @param {unknown} text Failure text.
 * @param {readonly RegExp[]} patterns Compiled quota patterns.
 * @returns {boolean} Whether the text marks a quota failure.
 */
export function isQuotaText(text, patterns) {
  if (!text) return false
  return isQuotaFailure(String(text), patterns)
}

/**
 * Whether a process id is still alive.
 * @param {number} pid Process id.
 * @returns {boolean} Whether the process exists.
 */
export function isProcessAlive(pid) {
  if (!pid || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error && error.code === 'EPERM'
  }
}

let cachedCodexBin = ''

/**
 * Locate the Codex executable used to resume a parked thread.
 * @returns {string} Path or command name of the Codex CLI.
 */
export function resolveCodexBin() {
  if (cachedCodexBin) return cachedCodexBin
  const fromEnv = process.env.CODEX_CLI_PATH
  if (fromEnv && existsSync(fromEnv)) {
    cachedCodexBin = fromEnv
    return cachedCodexBin
  }
  const lookup = process.platform === 'win32' ? 'where' : 'which'
  try {
    const result = spawnSync(lookup, ['codex'], { encoding: 'utf8', windowsHide: true })
    const first = String(result.stdout || '')
      .split(/\r?\n/)
      .map(line => line.trim())
      .find(Boolean)
    if (result.status === 0 && first) {
      cachedCodexBin = first
      return cachedCodexBin
    }
  } catch {
    // Fall through to the plain command name.
  }
  cachedCodexBin = 'codex'
  return cachedCodexBin
}

/**
 * Format a timestamp for the status report.
 * @param {number} timestamp Milliseconds since the epoch.
 * @returns {string} Local time stamp.
 */
export function formatTime(timestamp) {
  if (!timestamp) return '-'
  const date = new Date(timestamp)
  const pad = value => String(value).padStart(2, '0')
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  )
}