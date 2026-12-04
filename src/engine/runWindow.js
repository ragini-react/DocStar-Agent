// Working hours: the task queue (discovery, qualifying, sign-ups, submissions and their emails) starts new work only
// between run_window_start and run_window_end, India time. Outside them nothing new starts; a task already running
// finishes. Read-only checks (backlinks, listing searches, reading replies) keep their own timers all day.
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
