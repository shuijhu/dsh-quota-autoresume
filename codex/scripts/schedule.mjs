/**
 * Pure helpers of the Codex Quota Auto-Resume plugin: reset-boundary arithmetic and
 * quota-failure detection. Kept in its own module so the behaviour can be
 * tested without loading the plugin into a running Codex session.
 * This is the Codex copy of the shared schedule module of the plugin.
 */

/** Default quota reset boundaries, in local hours. 24 means midnight. */
export const DEFAULT_RESET_HOURS = Object.freeze([5, 10, 15, 20, 24])

/**
 * Default quota reset boundaries as clock slots (`HH:MM`). 24:00 is midnight of
 * the following day, so it is spelled `00:00` in the slot notation.
 */
export const DEFAULT_RESET_SLOTS = Object.freeze(['00:00', '05:00', '10:00', '15:00', '20:00'])

/**
 * Whether a value looks like a `HH:MM` clock slot.
 * @param {unknown} value Candidate value.
 * @returns {boolean} Whether the value is a well-formed slot.
 */
export function isSlotString(value) {
  if (typeof value !== 'string') return false
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!match) return false
  const hours = Number(match[1])
  const minutes = Number(match[2])
  return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59
}

/**
 * Normalize one reset slot into its `HH:MM` form.
 * @param {unknown} value Raw slot value: a `HH:MM` string or a number of minutes
 *   after midnight.
 * @returns {string | undefined} The normalized slot, or undefined when invalid.
 */
export function normalizeSlot(value) {
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 0 || value > 24 * 60) return undefined
    const hours = Math.floor(value / 60)
    const minutes = value % 60
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
  }
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (!isSlotString(text)) return undefined
  const [hours, minutes] = text.split(':')
  return `${hours.padStart(2, '0')}:${minutes}`
}

/**
 * Normalize a list of reset slots, dropping invalid entries and duplicates and
 * keeping the configured order.
 * @param {unknown} raw Raw slot list.
 * @returns {string[]} Normalized `HH:MM` slots.
 */
export function normalizeSlots(raw) {
  if (!Array.isArray(raw)) return []
  const seen = new Set()
  const result = []
  for (const entry of raw) {
    const slot = normalizeSlot(entry)
    if (!slot || seen.has(slot)) continue
    seen.add(slot)
    result.push(slot)
  }
  return result
}

/**
 * Convert reset hours into clock slots. The hour 24 becomes `00:00`.
 * @param {readonly number[]} hours Configured reset hours.
 * @returns {string[]} The equivalent clock slots.
 */
export function slotsFromHours(hours) {
  const slots = []
  for (const hour of hours) {
    if (!Number.isInteger(hour) || hour < 0 || hour > 24) continue
    const slot = hour === 24 ? '00:00' : `${String(hour).padStart(2, '0')}:00`
    if (!slots.includes(slot)) slots.push(slot)
  }
  return slots
}

/**
 * Every reset boundary near the given moment, in local time.
 * @param {Date} when Reference moment.
 * @param {readonly number[]} hours Configured reset hours.
 * @returns {Date[]} Candidate boundaries.
 */
export function boundariesAround(when, hours) {
  const candidates = []
  for (const hour of hours) {
    for (const dayOffset of [0, 1]) {
      const candidate = new Date(when)
      candidate.setDate(candidate.getDate() + dayOffset)
      if (hour === 24) candidate.setHours(0, 0, 0, 0)
      else candidate.setHours(hour, 0, 0, 0)
      candidates.push(candidate)
    }
  }
  return candidates
}

/**
 * Every reset boundary near the given moment, for a list of clock slots.
 * @param {Date} when Reference moment.
 * @param {readonly string[]} slots Configured `HH:MM` slots.
 * @returns {Date[]} Candidate boundaries.
 */
export function boundariesAroundSlots(when, slots) {
  const candidates = []
  for (const slot of slots) {
    const normalized = normalizeSlot(slot)
    if (!normalized) continue
    const [hours, minutes] = normalized.split(':').map(Number)
    for (const dayOffset of [-1, 0, 1]) {
      const candidate = new Date(when)
      candidate.setDate(candidate.getDate() + dayOffset)
      candidate.setHours(hours, minutes, 0, 0)
      candidates.push(candidate)
    }
  }
  return candidates
}

/**
 * The most recent reset boundary at or before the given moment.
 * @param {Date} when Reference moment.
 * @param {readonly number[]} hours Configured reset hours.
 * @returns {Date | undefined} The latest boundary that already happened.
 */
export function lastResetBefore(when, hours) {
  let latest
  for (const candidate of boundariesAround(when, hours)) {
    if (candidate.getTime() > when.getTime()) continue
    if (!latest || candidate.getTime() > latest.getTime()) latest = candidate
  }
  return latest
}

/**
 * The most recent reset boundary at or before the given moment, for slots.
 * @param {Date} when Reference moment.
 * @param {readonly string[]} slots Configured `HH:MM` slots.
 * @returns {Date | undefined} The latest boundary that already happened.
 */
export function lastResetBeforeSlots(when, slots) {
  let latest
  for (const candidate of boundariesAroundSlots(when, slots)) {
    if (candidate.getTime() > when.getTime()) continue
    if (!latest || candidate.getTime() > latest.getTime()) latest = candidate
  }
  return latest
}

/**
 * The next reset boundary strictly after the given moment.
 * @param {Date} when Reference moment.
 * @param {readonly number[]} hours Configured reset hours.
 * @returns {Date} The next boundary.
 */
export function nextResetAfter(when, hours) {
  let earliest
  for (const candidate of boundariesAround(when, hours)) {
    if (candidate.getTime() <= when.getTime()) continue
    if (!earliest || candidate.getTime() < earliest.getTime()) earliest = candidate
  }
  return earliest ?? new Date(when.getTime() + 60 * 60 * 1000)
}

/**
 * The next reset boundary strictly after the given moment, for slots.
 * @param {Date} when Reference moment.
 * @param {readonly string[]} slots Configured `HH:MM` slots.
 * @returns {Date} The next boundary.
 */
export function nextResetAfterSlots(when, slots) {
  let earliest
  for (const candidate of boundariesAroundSlots(when, slots)) {
    if (candidate.getTime() <= when.getTime()) continue
    if (!earliest || candidate.getTime() < earliest.getTime()) earliest = candidate
  }
  return earliest ?? new Date(when.getTime() + 60 * 60 * 1000)
}

/**
 * Whether a failure looks like an exhausted plan quota rather than a real bug.
 * @param {unknown} failure Failure value from the turn or the agent.
 * @param {readonly RegExp[]} patterns Configured quota patterns.
 * @returns {boolean} Whether the failure is a quota failure.
 */
export function isQuotaFailure(failure, patterns) {
  if (!failure) return false
  if (typeof failure === 'string') return patterns.some(pattern => pattern.test(failure))
  if (typeof failure !== 'object') return false
  const status = (failure).status
  if (status === 429 || status === 402 || status === '429') return true
  const parts = []
  for (const key of ['code', 'message', 'name', 'type', 'reason', 'statusText']) {
    const value = (failure)[key]
    if (typeof value === 'string' || typeof value === 'number') parts.push(String(value))
  }
  const cause = (failure).cause
  if (cause && typeof cause === 'object') {
    for (const key of ['code', 'message', 'name']) {
      const value = (cause)[key]
      if (typeof value === 'string') parts.push(value)
    }
  }
  const text = parts.join(' | ')
  return text.length > 0 && patterns.some(pattern => pattern.test(text))
}
