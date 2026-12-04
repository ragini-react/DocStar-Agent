import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createAutoSchedule, inWindow, lastSwitch, msUntilOpen } from '../../src/engine/runWindow.js'
import { setup } from '../helpers/setup.js'

const ist = (h, m = 0) => Date.parse(`2026-12-04T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+05:30`)
const w = { start: 11, end: 16 }

test('open from 11:00 to 15:59 India time, closed otherwise', () => {
  assert.equal(inWindow(ist(10, 59), w), false)
  assert.equal(inWindow(ist(11), w), true)
  assert.equal(inWindow(ist(15, 59), w), true)
  assert.equal(inWindow(ist(16), w), false)
  assert.equal(inWindow(ist(3), { start: 22, end: 6 }), true) // a window past midnight
})

test('waits until the next 11:00, today or tomorrow', () => {
  assert.equal(msUntilOpen(ist(10), w), 3600_000)
  assert.equal(msUntilOpen(ist(17), w), 18 * 3600_000)
  assert.equal(msUntilOpen(ist(12), w), 0)
})

test('the last scheduled switch: ON from 11:00, OFF from 16:00, the previous day OFF before 11:00', () => {
  assert.deepEqual(lastSwitch(ist(12), w), { at: ist(11), on: true })
  assert.deepEqual(lastSwitch(ist(17), w), { at: ist(16), on: false })
  assert.deepEqual(lastSwitch(ist(9), w), { at: ist(16) - 86400_000, on: false })
})

test('switches ON and OFF once per scheduled time; a manual change in between is left alone', async () => {
  const s = setup()
  s.db.prepare(`UPDATE system_settings SET value = '1' WHERE key = 'run_window_enabled'`).run()
  const calls = []
  const sched = createAutoSchedule({ db: s.db, activity: s.activity, apply: async on => calls.push(on), everyMs: 3600_000 })
  sched.stop()
  assert.equal(await sched.check(ist(11, 0)), true) // 11:00: ON
  assert.equal(await sched.check(ist(13)), null) // a person's OFF at 12:00 holds: nothing at 13:00
  assert.equal(await sched.check(ist(16, 1)), false) // 16:00: OFF
  assert.equal(await sched.check(ist(20)), null) // a person's ON at 18:00 holds through the evening
  assert.equal(await sched.check(ist(11) + 86400_000), true) // next day 11:00: ON
  assert.deepEqual(calls, [true, false, true])
})

test('a switch that fails is tried again, and counts only once it works', async () => {
  const s = setup()
  s.db.prepare(`UPDATE system_settings SET value = '1' WHERE key = 'run_window_enabled'`).run()
  let ok = false
  const sched = createAutoSchedule({ db: s.db, activity: s.activity, apply: async () => { if (!ok) throw new Error('Chrome not ready') }, everyMs: 3600_000 })
  sched.stop()
  assert.equal(await sched.check(ist(11, 1)), null)
  ok = true
  assert.equal(await sched.check(ist(11, 2)), true)
})
