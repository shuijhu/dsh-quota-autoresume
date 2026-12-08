/**
 * Checks for the Codex port of the quota auto-resume plugin: reset-boundary
 * arithmetic and quota-failure detection.
 *
 * Run: node test/schedule.test.mjs
 */
import assert from 'node:assert/strict'
import {
  DEFAULT_RESET_HOURS,
  DEFAULT_RESET_SLOTS,
  isQuotaFailure,
  isSlotString,
  lastResetBefore,
  lastResetBeforeSlots,
  nextResetAfter,
  nextResetAfterSlots,
  normalizeSlot,
  normalizeSlots,
  slotsFromHours,
} from '../scripts/schedule.mjs'
import { compilePatterns, isQuotaText, resolveSlots } from '../scripts/lib.mjs'

const HOURS = DEFAULT_RESET_HOURS
const patterns = [
  /rate[\s_-]?limit/i,
  /too many requests/i,
  /quota/i,
  /insufficient/i,
  /余额不足/,
  /额度/,
  /限流/,
  /限額/,
  /超出.{0,8}限制/,
  /429/,
]

/**
 * Format a moment as a local wall-clock stamp.
 * @param {Date} moment Moment to format.
 * @returns {string} `YYYY-MM-DD HH:mm:ss`.
 */
function stamp(moment) {
  const pad = value => String(value).padStart(2, '0')
  return `${moment.getFullYear()}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}`
    + ` ${pad(moment.getHours())}:${pad(moment.getMinutes())}:${pad(moment.getSeconds())}`
}

// --- reset boundaries ------------------------------------------------------

const cases = [
  ['2026-11-06T00:05:00', '2026-11-06 05:00:00'],
  ['2026-11-06T04:59:59', '2026-11-06 05:00:00'],
  ['2026-11-06T05:00:00', '2026-11-06 10:00:00'],
  ['2026-11-06T09:59:59', '2026-11-06 10:00:00'],
  ['2026-11-06T14:00:00', '2026-11-06 15:00:00'],
  ['2026-11-06T19:59:59', '2026-11-06 20:00:00'],
  ['2026-11-06T23:30:00', '2026-11-07 00:00:00'],
  ['2026-11-06T23:59:59', '2026-11-07 00:00:00'],
  ['2026-11-06T00:00:00', '2026-11-06 05:00:00'],
]

for (const [from, expected] of cases) {
  const next = nextResetAfter(new Date(from), HOURS)
  assert.equal(stamp(next), expected, `next reset after ${from}`)
}

for (const [from] of cases) {
  const moment = new Date(from)
  const previous = lastResetBefore(moment, HOURS)
  const next = nextResetAfter(moment, HOURS)
  assert.ok(previous, `a previous boundary exists for ${from}`)
  assert.ok(previous.getTime() <= moment.getTime(), `previous boundary precedes ${from}`)
  assert.ok(next.getTime() > moment.getTime(), `next boundary follows ${from}`)
  assert.ok(next.getTime() - previous.getTime() <= 5 * 60 * 60 * 1000, `gap stays within five hours for ${from}`)
}

// --- clock slots -----------------------------------------------------------

// The default slots must match the legacy default hours.
assert.deepEqual(
  [...slotsFromHours(DEFAULT_RESET_HOURS)].sort(),
  [...DEFAULT_RESET_SLOTS].sort(),
  'legacy hours map onto the default slots',
)

// Slot parsing accepts `HH:MM` in a few shapes and rejects everything else.
assert.equal(isSlotString('05:00'), true, 'a plain slot is accepted')
assert.equal(isSlotString('5:00'), true, 'a single-digit hour is accepted')
assert.equal(isSlotString('24:00'), false, 'hour 24 is not a valid slot')
assert.equal(isSlotString('05:60'), false, 'minute 60 is not a valid slot')
assert.equal(isSlotString('05-00'), false, 'a dash is not a separator')
assert.equal(isSlotString(5), false, 'a number is not a slot string')

assert.equal(normalizeSlot('5:00'), '05:00', 'a slot is padded')
assert.equal(normalizeSlot('05:30'), '05:30', 'a padded slot is kept')
assert.equal(normalizeSlot(330), '05:30', 'minutes after midnight are accepted')
assert.equal(normalizeSlot('bad'), undefined, 'an invalid slot is rejected')

// Normalizing a list drops invalid entries and duplicates but keeps the order.
assert.deepEqual(
  normalizeSlots(['10:00', '05:00', '10:00', 'nope', '05:30']),
  ['10:00', '05:00', '05:30'],
  'the slot list is cleaned up',
)
assert.deepEqual(normalizeSlots('10:00'), [], 'a non-list yields no slots')
assert.deepEqual(normalizeSlots(undefined), [], 'no slots at all')

// Minute-level slots move the boundary to the configured minute.
const minuteSlots = ['09:30']
assert.equal(stamp(nextResetAfterSlots(new Date('2026-11-06T08:00:00'), minuteSlots)), '2026-11-06 09:30:00', 'the next boundary honours the minute')
assert.equal(stamp(nextResetAfterSlots(new Date('2026-11-06T09:30:00'), minuteSlots)), '2026-11-07 09:30:00', 'the boundary repeats the next day')
assert.equal(stamp(lastResetBeforeSlots(new Date('2026-11-06T09:30:00'), minuteSlots)), '2026-11-06 09:30:00', 'the boundary at the exact minute counts as passed')

// The default slots behave like the legacy default hours.
assert.equal(stamp(nextResetAfterSlots(new Date('2026-11-06T23:30:00'), DEFAULT_RESET_SLOTS)), '2026-11-07 00:00:00', 'midnight is a default slot')
assert.equal(stamp(nextResetAfterSlots(new Date('2026-11-06T04:59:59'), DEFAULT_RESET_SLOTS)), '2026-11-06 05:00:00', 'the 05:00 slot is honoured')

// Previous and next boundaries must bracket the moment for every slot list.
for (const slots of [DEFAULT_RESET_SLOTS, ['00:00'], ['09:30', '21:45']]) {
  for (const [from] of cases) {
    const moment = new Date(from)
    const previous = lastResetBeforeSlots(moment, slots)
    const next = nextResetAfterSlots(moment, slots)
    assert.ok(previous, `a previous boundary exists for ${from}`)
    assert.ok(previous.getTime() <= moment.getTime(), `previous boundary precedes ${from}`)
    assert.ok(next.getTime() > moment.getTime(), `next boundary follows ${from}`)
  }
}

// --- slot resolution -------------------------------------------------------

// Explicit slots win over the legacy hours.
assert.deepEqual(
  resolveSlots({ resetSlots: ['06:30', '18:00'], resetHours: [5, 10] }),
  ['06:30', '18:00'],
  'the configured slots are used',
)

// Without slots the legacy hours are converted.
assert.deepEqual(
  resolveSlots({ resetSlots: [], resetHours: [5, 10, 15, 20, 24] }),
  ['00:00', '05:00', '10:00', '15:00', '20:00'],
  'legacy hours are converted into slots',
)

// A missing configuration falls back to the defaults.
assert.deepEqual(
  resolveSlots({}),
  [...DEFAULT_RESET_SLOTS],
  'the default slots are the fallback',
)

// --- quota-failure detection ----------------------------------------------

const minimax = {
  message: '429 {"type":"error","error":{"type":"rate_limit_error","message":"已触发 Token Plan 用量上限，请升级 Token Plan 套餐或购买额外用量。(2056)"}}',
  code: 'RATE_LIMIT',
}
assert.equal(isQuotaFailure(minimax, patterns), true, 'MiniMax Token Plan limit is detected')
assert.equal(isQuotaFailure({ code: 'rate_limit_error', status: 429 }, patterns), true, 'HTTP 429 is detected')
assert.equal(isQuotaFailure({ message: 'insufficient balance' }, patterns), true, 'balance errors are detected')
assert.equal(isQuotaFailure('额度不足', patterns), true, 'Chinese quota errors are detected')
assert.equal(isQuotaFailure({ message: 'connect ECONNREFUSED 127.0.0.1:11434', code: 'ECONNREFUSED' }, patterns), false, 'connection errors are ignored')
assert.equal(isQuotaFailure({ message: 'file not found' }, patterns), false, 'missing files are ignored')
assert.equal(isQuotaFailure({ message: 'invalid request: missing field "model"' }, patterns), false, 'bad requests are ignored')
assert.equal(isQuotaFailure(undefined, patterns), false, 'no failure is not a quota failure')

// --- the plugin helpers ---------------------------------------------------

assert.equal(isQuotaText('429 Too Many Requests', patterns), true, 'the plugin detects a rate limit')
assert.equal(isQuotaText('一切正常', patterns), false, 'the plugin ignores ordinary text')
assert.equal(isQuotaText('', patterns), false, 'the plugin ignores empty text')

const compiled = compilePatterns({ quotaPatterns: ['rate[\\s_-]?limit', '余额不足'] })
assert.equal(compiled.length, 2, 'both configured patterns compile')
assert.equal(isQuotaText('rate_limit', compiled), true, 'the compiled patterns match')
assert.equal(isQuotaText('余额不足', compiled), true, 'the compiled Chinese patterns match')
assert.equal(compilePatterns({ quotaPatterns: [] }).length > 0, true, 'the built-in patterns are the fallback')

console.log('schedule.test.mjs: all checks passed')
