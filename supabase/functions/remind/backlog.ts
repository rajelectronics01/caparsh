// The one-lecture-per-class-day backlog, from a small saved snapshot of the app's numbers.
// The app saves the snapshot whenever lectures change; the reminder server rebuilds today's backlog from it,
// so a push is correct even if the app has not been opened for days.
import { addDaysISO, classDays, isClassDay, lecturesBehind } from './classdays.ts'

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
  /** Finish-by date from the faculty's schedule; when set, the daily need comes from it. */
  deadline?: string
  /** The faculty's position: on `date` the class is lecture number `before + 1`, so `before` lectures come earlier. */
  anchor?: { date: string; before: number }
}
export interface AlertState {
  updatedAt: string
  /** Extra lectures a day while there is a backlog (3 + 1 = 4). */
  extra: number
  subjects: AlertSubject[]
}

export interface BacklogRow extends AlertSubject {
  /** Days behind the schedule. */
  behind: number
  /** Lectures behind the schedule (the same thing before it is turned into days). */
  behindLectures: number
  classToday: boolean
  /** Lectures to do today to stay on schedule (0 when no class today). */
  required: number
  /** Class days left to the deadline, today included (0 without a deadline). */
  daysLeft: number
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
  /** True when the numbers come from finish-by dates rather than one a day. */
  scheduled: boolean
}

/** One subject's numbers for today: days behind, and the lectures to do today. */
export function scheduleRow(s: AlertSubject, today: string): BacklogRow {
  const doneToday = s.doneDate === today ? s.doneToday : 0
  const remaining = Math.max(0, s.total - s.done)
  if (s.deadline && s.total > 0) {
    const doneBefore = Math.max(0, s.done - doneToday)
    const remStart = Math.max(0, s.total - doneBefore)
    const daysLeft = classDays(today, s.deadline, s.off)
    const a = s.anchor
    const perDay = a ? Math.max(0.01, (s.total - a.before) / Math.max(1, classDays(a.date, s.deadline, s.off))) : s.total / Math.max(1, classDays(s.since, s.deadline, s.off))
    // From the faculty's position: before that day, one lecture back per class day; after it, the straight line to the date.
    const expected = a
      ? today >= a.date
        ? a.before + perDay * classDays(a.date, addDaysISO(today, -1), s.off)
        : Math.max(0, a.before - classDays(today, addDaysISO(a.date, -1), s.off))
      : perDay * classDays(s.since, addDaysISO(today, -1), s.off)
    // Everything watched counts, today's too: two more lectures watched always means two fewer behind.
    const behindLec = remaining === 0 ? 0 : Math.min(remaining, Math.max(0, Math.round(expected - s.done)))
    const behind = Math.min(remaining, Math.round(behindLec / perDay))
    const classToday = remStart > 0 && today >= s.since && isClassDay(today, s.off)
    const required = today > s.deadline ? remStart : classToday ? Math.min(remStart, Math.max(1, Math.round(remStart / Math.max(1, daysLeft)))) : 0
    return { ...s, doneToday, behind, behindLectures: behindLec, classToday, required, daysLeft }
  }
  const behind = remaining === 0 ? 0 : Math.min(remaining, lecturesBehind({ since: s.since, today, off: s.off, done: s.done, doneToday }))
  const classToday = remaining > 0 && today >= s.since && isClassDay(today, s.off)
  return { ...s, doneToday, behind, behindLectures: behind, classToday, required: classToday ? 1 : 0, daysLeft: 0 }
}

export function summarizeBacklog(state: AlertState, today: string): BacklogSummary {
  const rows = state.subjects.map((s) => scheduleRow(s, today))
  const behind = rows.reduce((a, r) => a + r.behind, 0)
  const base = rows.filter((r) => r.classToday).length
  const scheduled = rows.some((r) => r.deadline)
  const extra = scheduled ? 0 : Math.max(0, state.extra)
  const target = rows.reduce((a, r) => a + r.required, 0) + (behind > 0 ? extra : 0)
  const doneToday = rows.reduce((a, r) => a + r.doneToday, 0)
  const left = scheduled ? rows.reduce((a, r) => a + Math.max(0, r.required - r.doneToday), 0) : Math.max(0, target - doneToday)
  return { rows, behind, base, target, doneToday, left, daysToClear: behind > 0 && extra > 0 ? Math.ceil(behind / extra) : 0, scheduled }
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

/** The push text for a reminder, or null when there is nothing to nag about (target done and no backlog). */
export function backlogMessage(label: string, state: AlertState, today: string): string | null {
  const s = summarizeBacklog(state, today)
  if (!s.rows.length) return label
  if (s.behind === 0 && s.left === 0) return null
  const parts = [label.trim()]
  if (s.behind > 0) parts.push(`Backlog: ${plural(s.behind, 'day')} behind (${s.rows.filter((r) => r.behind > 0).map((r) => `${r.short} ${r.behind}`).join(', ')})`)
  if (s.left > 0) parts.push(`Today: ${s.left} of ${s.target} lectures left${s.scheduled ? ` (${s.rows.filter((r) => r.required - r.doneToday > 0).map((r) => `${r.short} ${r.required - r.doneToday}`).join(', ')})` : ''}`)
  else parts.push("Today's target is done")
  return parts.filter(Boolean).join(' · ')
}
