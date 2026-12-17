// The one-lecture-per-class-day backlog, from a small saved snapshot of the app's numbers.
// The app saves the snapshot whenever lectures change; the reminder server rebuilds today's backlog from it,
// so a push is correct even if the app has not been opened for days.
import { isClassDay, lecturesBehind } from './classdays.ts'

export interface AlertSubject {
  id: string
  short: string
  /** The day the one-a-day plan starts counting for this subject. */
  since: string
  /** Weekdays with no class (0 = Sunday). */
  off: number[]
  /** Lectures watched / in the list. */
  done: number
  total: number
  /** Lectures finished on `doneDate`. */
  doneToday: number
  doneDate: string
}
export interface AlertState {
  updatedAt: string
  /** Extra lectures a day while there is a backlog (3 + 1 = 4). */
  extra: number
  subjects: AlertSubject[]
}

export interface BacklogRow extends AlertSubject {
  behind: number
  classToday: boolean
}
export interface BacklogSummary {
  rows: BacklogRow[]
  behind: number
  /** Subjects with a class today. */
  base: number
  target: number
  doneToday: number
  left: number
  /** Days of catching up at the extra rate. */
  daysToClear: number
}

export function summarizeBacklog(state: AlertState, today: string): BacklogSummary {
  const rows: BacklogRow[] = state.subjects.map((s) => {
    const remaining = Math.max(0, s.total - s.done)
    const doneToday = s.doneDate === today ? s.doneToday : 0
    const behind = remaining === 0 ? 0 : Math.min(remaining, lecturesBehind({ since: s.since, today, off: s.off, done: s.done, doneToday }))
    const classToday = remaining > 0 && today >= s.since && isClassDay(today, s.off)
    return { ...s, doneToday, behind, classToday }
  })
  const behind = rows.reduce((a, r) => a + r.behind, 0)
  const base = rows.filter((r) => r.classToday).length
  const extra = Math.max(0, state.extra)
  const target = base + (behind > 0 ? extra : 0)
  const doneToday = rows.reduce((a, r) => a + r.doneToday, 0)
  return { rows, behind, base, target, doneToday, left: Math.max(0, target - doneToday), daysToClear: behind > 0 && extra > 0 ? Math.ceil(behind / extra) : 0 }
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

/** The push text for a reminder, or null when there is nothing to nag about (target done and no backlog). */
export function backlogMessage(label: string, state: AlertState, today: string): string | null {
  const s = summarizeBacklog(state, today)
  if (!s.rows.length) return label
  if (s.behind === 0 && s.left === 0) return null
  const parts = [label.trim()]
  if (s.behind > 0) parts.push(`Backlog: ${plural(s.behind, 'day')} behind (${s.rows.filter((r) => r.behind > 0).map((r) => `${r.short} ${r.behind}`).join(', ')})`)
  if (s.left > 0) parts.push(`Today: ${s.left} of ${s.target} lectures left`)
  else parts.push("Today's target is done")
  return parts.filter(Boolean).join(' · ')
}
