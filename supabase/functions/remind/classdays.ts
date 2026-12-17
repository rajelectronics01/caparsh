// Class-day arithmetic shared by the app and the reminder server, so both count the backlog identically.
// Dates are plain "YYYY-MM-DD" strings in the person's own time zone; weekdays are 0 = Sunday .. 6 = Saturday.

const DAY = 86400000
const utc = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}
export const dowOf = (iso: string) => new Date(utc(iso)).getUTCDay()
export const addDaysISO = (iso: string, n: number) => new Date(utc(iso) + n * DAY).toISOString().slice(0, 10)
export const diffDaysISO = (a: string, b: string) => Math.round((utc(b) - utc(a)) / DAY)

/** Weekdays with no class for a subject by default: Sundays, except Law, which is taught every day. */
export const defaultOffDays = (subjectId: string, group: number): number[] => (subjectId === 'law' ? [] : group === 1 ? [0] : [])

export const isClassDay = (iso: string, off: number[]) => !off.includes(dowOf(iso))

/** Class days from `from` to `to`, both included. */
export function classDays(from: string, to: string, off: number[]): number {
  if (to < from) return 0
  const total = diffDaysISO(from, to) + 1
  const offCount = new Set(off.filter((d) => d >= 0 && d <= 6)).size
  let n = Math.floor(total / 7) * (7 - offCount)
  for (let i = Math.floor(total / 7) * 7; i < total; i++) if (isClassDay(addDaysISO(from, i), off)) n++
  return n
}

/**
 * Lectures a subject is behind: one lecture is due on every class day from `since`, counting today only once today's lecture
 * is done (so today's own lecture is "to do", not "behind"). `done` is every lecture watched so far, `doneToday` those finished today.
 */
export function lecturesBehind(p: { since: string; today: string; off: number[]; done: number; doneToday: number }): number {
  const planned = classDays(p.since, p.today, p.off)
  const owed = Math.max(0, planned - p.done)
  const own = p.today >= p.since && isClassDay(p.today, p.off) && p.doneToday < 1 ? 1 : 0
  return Math.max(0, owed - own)
}
