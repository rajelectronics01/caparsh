import { describe, expect, it } from 'vitest'
import { setWatched, tickLectures } from './actions'
import { buildAlertState, lectureCount, lectureLog, lecturePace, lecturePlan, lecturesPerDay, lectureStreak, offDaysOf, summarize } from './analytics'
import { lectureUnits, planListImport, unitDone } from './lectureLists'
import { seedRecords } from './seed'
import { assemble } from './store'
import { backlogMessage } from '../../supabase/functions/remind/backlog'

/** The one-a-day rules are tested without finish-by dates; schedule.test.ts covers the dates. */
const noDates = <T extends { subjects: { lectureTargetDate?: string }[] }>(d: T): T => ({ ...d, subjects: d.subjects.map((x) => ({ ...x, lectureTargetDate: undefined, classDates: [] })) })

const loaded = () => {
  const d = noDates(assemble(seedRecords()))
  for (const k of ['aa', 'law', 'dt'] as const) {
    const plan = planListImport(d, k)
    d.chapters = [...d.chapters.map((c) => plan.chapters.find((x) => x.id === c.id) ?? c), ...plan.chapters.filter((x) => !d.chapters.some((c) => c.id === x.id))]
  }
  return d
}
/** Watch the first n lectures of a subject, each dated `date`. */
const watch = (d: ReturnType<typeof loaded>, sid: string, n: number, date: string, from = 0) => {
  const us = lectureUnits(d.chapters.filter((c) => c.subjectId === sid)).slice(from, from + n)
  const ids = new Map<string, string[]>()
  for (const u of us) for (const p of u.parts) ids.set(p.chapter.id, [...(ids.get(p.chapter.id) ?? []), p.lecture.id])
  d.chapters = d.chapters.map((c) => (ids.has(c.id) ? tickLectures(c, ids.get(c.id)!, date) : c))
}
const plan = (d: ReturnType<typeof loaded>, today: string) => summarize(d, today).plan
const row = (d: ReturnType<typeof loaded>, today: string, id: string) => summarize(d, today).daily.find((x) => x.subject.id === id)!

describe('class days per subject', () => {
  it('Adv Acc, DT and GST have Sundays off; Law is every day', () => {
    const d = noDates(assemble(seedRecords()))
    const off = Object.fromEntries(d.subjects.filter((s) => s.group === 1).map((s) => [s.id, offDaysOf(s)]))
    expect(off).toEqual({ aa: [0], law: [], dt: [0], gst: [0] })
  })
  it('an older account with no setting still gets the default', () => {
    const d = noDates(assemble(seedRecords()))
    const aa = { ...d.subjects.find((s) => s.id === 'aa')!, offDays: undefined }
    expect(offDaysOf(aa)).toEqual([0])
    expect(offDaysOf({ ...aa, offDays: [0, 6] })).toEqual([0, 6]) // an edited setting wins
  })
})

describe('the plan on real dates', () => {
  it('17 Dec 2026 (Thursday), nothing watched: 27 behind for Adv Acc and DT, 31 for Law', () => {
    const d = loaded()
    expect(row(d, '2026-12-17', 'aa').behind).toBe(27) // 16 Nov to 16 Dec is 31 days, minus 4 Sundays
    expect(row(d, '2026-12-17', 'dt').behind).toBe(27)
    expect(row(d, '2026-12-17', 'law').behind).toBe(31)
    const p = plan(d, '2026-12-17')
    expect(p.behind).toBe(85)
    expect(p.base).toBe(3)
    expect(p.target).toBe(4) // 3 lectures + 1 to catch up
    expect(p.left).toBe(4)
    expect(p.extraFrom!.id).toBe('law') // the most behind takes the extra one
    expect(p.daysToClear).toBe(85)
  })
  it('Sunday 20 Dec: only Law has class, so 1 lecture (2 while behind)', () => {
    const d = loaded()
    const p = plan(d, '2026-12-20')
    expect(p.base).toBe(1)
    expect(p.target).toBe(2)
    expect(row(d, '2026-12-20', 'aa').classToday).toBe(false)
    expect(row(d, '2026-12-20', 'law').classToday).toBe(true)
    // Adv Acc owes one lecture per Mon-Sat. Saturday's own lecture is "to do" on the Saturday and "behind" from Sunday;
    // Sunday itself adds nothing, and Monday's own lecture is again "to do".
    const aa = ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'].map((day) => row(d, day, 'aa').behind)
    expect(aa).toEqual([29, 30, 30, 31])
    // Law has class every day, including the Sunday, so it grows by one each day.
    const law = ['2026-12-19', '2026-12-20', '2026-12-21'].map((day) => row(d, day, 'law').behind)
    expect(law).toEqual([33, 34, 35])
  })
  it('with no backlog the target is just one per subject with class', () => {
    const d = loaded()
    watch(d, 'aa', 30, '2026-11-20')
    watch(d, 'law', 40, '2026-11-20')
    watch(d, 'dt', 30, '2026-11-20')
    const p = plan(d, '2026-12-17')
    expect(p.behind).toBe(0)
    expect(p.target).toBe(3)
    expect(p.extra).toBe(1)
    expect(p.daysToClear).toBe(0)
  })
  it('counts today\'s lectures against the target and what is left', () => {
    const d = loaded()
    watch(d, 'aa', 1, '2026-12-17')
    watch(d, 'dt', 1, '2026-12-17')
    const p = plan(d, '2026-12-17')
    expect(p.doneToday).toBe(2)
    expect(p.left).toBe(2)
    expect(row(d, '2026-12-17', 'aa').behind).toBe(27) // today's lecture does not clear the 27 earlier days
  })
  it('the extra lectures a day is a setting', () => {
    const d = loaded()
    d.settings.catchUpExtra = 2
    expect(plan(d, '2026-12-17')).toMatchObject({ target: 5, extra: 2 })
    expect(plan(d, '2026-12-17').daysToClear).toBe(43) // ceil(85 / 2)
    d.settings.catchUpExtra = 0
    expect(plan(d, '2026-12-17')).toMatchObject({ target: 3, daysToClear: 0 })
  })
  it('the snapshot the push server reads gives the same numbers as the app', () => {
    const d = loaded()
    watch(d, 'aa', 5, '2026-12-10')
    const s = summarize(d, '2026-12-17')
    const state = buildAlertState(s.daily, d.settings, '2026-12-17')
    expect(state.subjects.map((x) => x.id)).toEqual(['aa', 'law', 'dt']) // GST is waiting, so it is left out
    expect(backlogMessage('Lectures', state, '2026-12-17')).toBe(`Lectures · Backlog: ${s.plan.behind} days behind (Adv Acc ${row(d, '2026-12-17', 'aa').behind}, Law 31, DT 27) · Today: 4 of 4 lectures left`)
    expect(lecturePlan(s.daily, d.settings, '2026-12-17')).toEqual(s.plan)
  })
})

describe('lecture counts per day', () => {
  it('a lecture counts on the day its last part was ticked; synced ones carry no date', () => {
    const d = loaded()
    watch(d, 'aa', 2, '2026-12-15')
    watch(d, 'aa', 1, '2026-12-16', 2)
    watch(d, 'law', 1, '2026-12-16')
    const log = lectureLog(d)
    expect(lectureCount(log, '2026-12-15', '2026-12-15')).toBe(2)
    expect(lectureCount(log, '2026-12-16', '2026-12-16')).toBe(2)
    expect(lectureCount(log, '2026-12-16', '2026-12-16', 'aa')).toBe(1)
    const synced = setWatched(d.chapters.filter((c) => c.subjectId === 'dt'), 5)
    d.chapters = d.chapters.map((c) => synced.chapters.find((x) => x.id === c.id) ?? c)
    expect(lectureCount(lectureLog(d), '2020-01-01', '2030-01-01', 'dt')).toBe(0)
    expect(row(d, '2026-12-17', 'dt').unitsDone).toBe(5) // but they do count as watched
  })
  it('a half-watched lecture does not count', () => {
    const d = loaded()
    const ch = d.chapters.find((c) => c.id === 'aa-01')!
    d.chapters = d.chapters.map((c) => (c.id === 'aa-01' ? { ...ch, lectures: ch.lectures!.map((l, i) => (i === 0 ? { ...l, done: true, doneAt: '2026-12-16' } : l)) } : c))
    expect(lectureCount(lectureLog(d), '2026-12-16', '2026-12-16')).toBe(0)
  })
  it('streak: days in a row with at least one lecture', () => {
    const d = loaded()
    for (const day of ['2026-12-12', '2026-12-13', '2026-12-14', '2026-12-16', '2026-12-17']) watch(d, 'law', 1, day, ['2026-12-12', '2026-12-13', '2026-12-14', '2026-12-16', '2026-12-17'].indexOf(day))
    const log = lectureLog(d)
    expect(lectureStreak(log, '2026-12-17')).toEqual({ current: 2, best: 3 })
    expect(lectureStreak(log, '2026-12-18').current).toBe(2) // today has none yet: yesterday still counts
    expect(lectureStreak(log, '2026-12-19').current).toBe(0)
  })
  it('lectures per day by subject', () => {
    const d = loaded()
    watch(d, 'aa', 1, '2026-12-16')
    watch(d, 'dt', 1, '2026-12-16')
    watch(d, 'dt', 1, '2026-12-17', 1)
    const rows = lecturesPerDay(lectureLog(d), d.subjects, '2026-12-16', '2026-12-17')
    expect(rows[0]).toMatchObject({ date: '2026-12-16', aa: 1, dt: 1, total: 2 })
    expect(rows[1]).toMatchObject({ date: '2026-12-17', dt: 1, total: 1 })
  })
  it('pace: needed per class day to finish by the exam, from the recent rate', () => {
    const d = loaded()
    watch(d, 'aa', 14, '2026-12-10')
    const s = summarize(d, '2026-12-17')
    const aa = lecturePace(s.daily, s.lectureLog, d.settings.examDate, '2026-12-17').find((p) => p.subject.id === 'aa')!
    expect(aa.left).toBe(72)
    expect(aa.perDay).toBeCloseTo(1, 5) // 14 lectures in 14 days
    expect(aa.finish).toBe('2027-02-27') // 72 more days at one a day
    expect(aa.onTime).toBe(true)
    expect(aa.needed).toBeCloseTo(72 / 221, 3) // 221 class days from 18 Dec 2026 to 1 Sep 2027 (258 days, 37 Sundays)
  })
})

describe('fix my progress', () => {
  it('ticks the first N lectures (all their parts) and unticks the rest', () => {
    const d = loaded()
    const aa = d.chapters.filter((c) => c.subjectId === 'aa')
    const r = setWatched(aa, 12)
    expect(r.ticked).toBe(12)
    expect(r.unticked).toBe(0)
    d.chapters = d.chapters.map((c) => r.chapters.find((x) => x.id === c.id) ?? c)
    const units = lectureUnits(d.chapters.filter((c) => c.subjectId === 'aa'))
    expect(units.filter(unitDone)).toHaveLength(12)
    expect(units[11].label).toBe('Lecture 12')
    expect(unitDone(units[12])).toBe(false)
    // lowering it unticks only the extra ones
    const back = setWatched(d.chapters.filter((c) => c.subjectId === 'aa'), 10)
    expect(back).toMatchObject({ ticked: 0, unticked: 2 })
    // and the same number changes nothing
    expect(setWatched(d.chapters.filter((c) => c.subjectId === 'aa'), 12)).toMatchObject({ ticked: 0, unticked: 0, chapters: [] })
  })
  it('finishes a half-watched lecture, and never goes past the end', () => {
    const d = loaded()
    const aa = d.chapters.filter((c) => c.subjectId === 'aa')
    const r = setWatched(aa, 1) // lecture 01 has part 1 at 70%
    expect(r.ticked).toBe(1)
    const all = setWatched(aa, 999)
    expect(all.ticked).toBe(86)
  })
  it('changes the backlog the way you would expect', () => {
    const d = loaded()
    const r = setWatched(d.chapters.filter((c) => c.subjectId === 'aa'), 20)
    d.chapters = d.chapters.map((c) => r.chapters.find((x) => x.id === c.id) ?? c)
    expect(row(d, '2026-12-17', 'aa').behind).toBe(7) // 28 class days, 20 watched, today's still to do
  })
})
