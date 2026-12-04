// Working hours: the automation (task queue and outreach emails) is switched ON at run_window_start and OFF at
// run_window_end, India time. A person can switch it ON or OFF at any time; that holds until the next scheduled
// switch. Read-only checks (backlinks, listing searches, reading replies) keep their own timers all day.
import { getSetting, numSetting } from '../db/index.js'

export const RUN_WINDOW_TZ = 'Asia/Kolkata'
const IST_OFFSET_MS = 330 * 60_000 // India has no daylight saving

/** Pure: is `at` (ms) inside [start, end) hours, India time? start === end means always open. */
export function inWindow(at, { start, end }) {
  if (start === end) return true
  const h = new Date(at + IST_OFFSET_MS).getUTCHours()
  return start < end ? h >= start && h < end : h >= start || h < end
}

/** Pure: ms from `at` until the window next opens (0 when it is open). */
export function msUntilOpen(at, { start, end }) {
  if (inWindow(at, { start, end })) return 0
  const local = new Date(at + IST_OFFSET_MS)
  const open = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), start) - IST_OFFSET_MS
  return open > at ? open - at : open + 86400_000 - at
}

export function runWindowOf(db) {
  return {
    enabled: getSetting(db, 'run_window_enabled', '1') !== '0',
    start: numSetting(db, 'run_window_start', 11),
    end: numSetting(db, 'run_window_end', 16)
  }
}

/** Is the queue allowed to start work now? `wait` is how long until it is. */
export function windowState(db, at = Date.now()) {
  const w = runWindowOf(db)
  if (!w.enabled) return { open: true, wait: 0, ...w }
  const wait = msUntilOpen(at, w)
  return { open: wait === 0, wait, ...w }
}

/** Pure: the most recent scheduled switch at or before `at`: { at, on } (on = the 11:00 start, off = the 16:00 stop). */
export function lastSwitch(at, { start, end }) {
  const local = new Date(at + IST_OFFSET_MS)
  const day = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - IST_OFFSET_MS
  const marks = []
  for (const d of [day - 86400_000, day]) marks.push({ at: d + start * 3600_000, on: true }, { at: d + end * 3600_000, on: false })
  return marks.filter(m => m.at <= at).sort((a, b) => b.at - a.at)[0]
}

/**
 * Switches the automation on at the start hour and off at the end hour, India time. It acts only when a scheduled
 * time passes (or was missed while the Mac was off), so a person's own ON or OFF in between stays until the next one.
 * `apply(on)` does the switching (agent start/pause and outreach auto-send).
 */
export function createAutoSchedule({ db, activity, apply, everyMs = 30_000 }) {
  let failedKey = null
  async function check(at = Date.now()) {
    const w = runWindowOf(db)
    if (!w.enabled || w.start === w.end) return null
    const sw = lastSwitch(at, w)
    const key = `${sw.on ? 'on' : 'off'}@${new Date(sw.at).toISOString()}`
    if (getSetting(db, 'run_window_applied') === key) return null
    try {
      await apply(sw.on)
      db.prepare(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('run_window_applied', ?)`).run(key)
      activity.info(sw.on ? 'scheduled_on' : 'scheduled_off', sw.on
        ? `Scheduled start (${w.start}:00 IST): automation and outreach emails switched ON until ${w.end}:00`
        : `Scheduled stop (${w.end}:00 IST): automation and outreach emails switched OFF until ${w.start}:00 tomorrow`)
    } catch (e) { // tried again every 30 s (e.g. Chrome not up yet); logged once
      if (failedKey !== key) { failedKey = key; activity.warn('scheduled_switch_failed', `Scheduled ${sw.on ? 'start' : 'stop'} failed, retrying: ${e.message}`) }
      return null
    }
    return sw.on
  }
  const timer = setInterval(() => { check().catch(() => {}) }, everyMs)
  timer.unref?.()
  return { check, stop: () => clearInterval(timer) }
}
