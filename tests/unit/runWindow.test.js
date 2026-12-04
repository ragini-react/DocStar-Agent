import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inWindow, msUntilOpen, windowState } from '../../src/engine/runWindow.js'
import { setup, platformAt } from '../helpers/setup.js'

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

test('outside working hours the queue starts nothing; switching the window off lets it run', async () => {
  const s = setup()
  s.db.prepare(`UPDATE system_settings SET value = '1' WHERE key = 'run_window_enabled'`).run()
  const h = new Date(Date.now() + 330 * 60_000).getUTCHours() // a window that excludes the current India hour
  s.db.prepare(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('run_window_start', ?), ('run_window_end', ?)`).run(String((h + 1) % 24), String((h + 2) % 24))
  assert.equal(windowState(s.db).open, false)
  let runs = 0
  s.orchestrator.register('qualify', async () => { runs++ })
  s.orchestrator.enqueue(platformAt(s, 'discovered'), 'qualify')
  s.run()
  await s.orchestrator.drain(300)
  assert.equal(runs, 0)
  s.db.prepare(`UPDATE system_settings SET value = '0' WHERE key = 'run_window_enabled'`).run()
  await s.orchestrator.drain(1000)
  assert.equal(runs, 1)
})
