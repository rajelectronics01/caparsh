import { describe, expect, it } from 'vitest'
import { backlogMessage, summarizeBacklog, type AlertState } from '../../supabase/functions/remind/backlog'
import { addDaysISO, classDays, defaultOffDays, diffDaysISO, dowOf, isClassDay, lecturesBehind } from '../../supabase/functions/remind/classdays'

describe('dates', () => {
  it('weekdays and arithmetic', () => {
    expect(dowOf('2026-11-16')).toBe(1) // Monday, the day preparation started
    expect(dowOf('2026-11-22')).toBe(0) // a Sunday
    expect(addDaysISO('2026-11-30', 1)).toBe('2026-12-01')
    expect(diffDaysISO('2026-11-16', '2026-12-17')).toBe(31)
  })
  it('Sundays are off except for Law', () => {
    expect(defaultOffDays('aa', 1)).toEqual([0])
    expect(defaultOffDays('dt', 1)).toEqual([0])
    expect(defaultOffDays('law', 1)).toEqual([])
    expect(defaultOffDays('cma', 2)).toEqual([])
  })
})

describe('class days', () => {
  it('16 Nov to 17 Dec is 32 days: 28 class days without Sundays, 32 with Law', () => {
    expect(classDays('2026-11-16', '2026-12-17', [0])).toBe(28) // Sundays 22 Nov, 29 Nov, 6 Dec, 13 Dec are skipped
    expect(classDays('2026-11-16', '2026-12-17', [])).toBe(32)
  })
  it('edges', () => {
    expect(classDays('2026-11-22', '2026-11-22', [0])).toBe(0) // a lone Sunday
    expect(classDays('2026-11-16', '2026-11-16', [0])).toBe(1)
    expect(classDays('2026-11-17', '2026-11-16', [0])).toBe(0)
    expect(classDays('2026-11-16', '2026-11-22', [0])).toBe(6) // Monday to Sunday
    expect(classDays('2026-11-16', '2026-11-29', [0])).toBe(12)
    expect(isClassDay('2026-11-22', [0])).toBe(false)
  })
})

describe('lectures behind', () => {
  const base = { since: '2026-11-16', off: [0] as number[] }
  it("a day of class gives one lecture; today's own is to do, not behind", () => {
    expect(lecturesBehind({ ...base, today: '2026-11-16', done: 0, doneToday: 0 })).toBe(0)
    expect(lecturesBehind({ ...base, today: '2026-11-17', done: 0, doneToday: 0 })).toBe(1)
  })
  it('Sundays add nothing for Adv Acc and DT, but do for Law', () => {
    // Monday 16 to Monday 23: AA has 7 class days (no Sunday 22nd), Law 8
    expect(lecturesBehind({ ...base, today: '2026-11-23', done: 0, doneToday: 0 })).toBe(6)
    expect(lecturesBehind({ since: base.since, off: [], today: '2026-11-23', done: 0, doneToday: 0 })).toBe(7)
    // on the Sunday itself AA owes only Monday to Saturday (6), Law owes 6 earlier days plus nothing for "today" (still to do)
    expect(lecturesBehind({ ...base, today: '2026-11-22', done: 0, doneToday: 0 })).toBe(6)
    expect(lecturesBehind({ since: base.since, off: [], today: '2026-11-22', done: 0, doneToday: 0 })).toBe(6)
  })
  it("watching today's lecture does not clear earlier days; catching up does", () => {
    expect(lecturesBehind({ ...base, today: '2026-11-19', done: 1, doneToday: 1 })).toBe(3) // 16th, 17th, 18th owed
    expect(lecturesBehind({ ...base, today: '2026-11-19', done: 4, doneToday: 1 })).toBe(0)
    expect(lecturesBehind({ ...base, today: '2026-11-19', done: 9, doneToday: 0 })).toBe(0) // ahead never goes negative
  })
  it('as of 17 Dec with nothing watched: 27 days behind for Adv Acc and DT, 31 for Law', () => {
    expect(lecturesBehind({ ...base, today: '2026-12-17', done: 0, doneToday: 0 })).toBe(27)
    expect(lecturesBehind({ since: base.since, off: [], today: '2026-12-17', done: 0, doneToday: 0 })).toBe(31)
  })
})

describe('backlog summary and push text', () => {
  const sub = (id: string, short: string, off: number[], done: number, total: number, doneToday = 0) => ({ id, short, since: '2026-11-16', off, done, total, doneToday, doneDate: '2026-12-17' })
  const state: AlertState = { updatedAt: '2026-12-17T08:00:00Z', extra: 1, subjects: [sub('aa', 'Adv Acc', [0], 20, 86), sub('law', 'Law', [], 25, 94), sub('dt', 'DT', [0], 22, 63)] }
  it('target is one per subject plus 1 while behind (4), and days to clear', () => {
    const s = summarizeBacklog(state, '2026-12-17')
    expect(s.rows.map((r) => [r.short, r.behind])).toEqual([['Adv Acc', 7], ['Law', 6], ['DT', 5]])
    expect(s.behind).toBe(18)
    expect(s.base).toBe(3)
    expect(s.target).toBe(4)
    expect(s.left).toBe(4)
    expect(s.daysToClear).toBe(18)
  })
  it('counts what was finished today and keeps it separate from a different day', () => {
    const done = { ...state, subjects: state.subjects.map((x) => (x.id === 'aa' ? { ...x, done: 21, doneToday: 1 } : x)) }
    const s = summarizeBacklog(done, '2026-12-17')
    expect(s.doneToday).toBe(1)
    expect(s.left).toBe(3)
    expect(s.rows[0].behind).toBe(7) // doing today's lecture leaves the 7 earlier days exactly as they were
    // the same snapshot read the next day: yesterday's count no longer applies
    expect(summarizeBacklog(done, '2026-12-18').doneToday).toBe(0)
  })
  it('Sunday: only Law has class, so the base is 1 and the target 2 while behind', () => {
    const s = summarizeBacklog(state, '2026-12-20') // a Sunday
    expect(s.base).toBe(1)
    expect(s.target).toBe(2)
    expect(s.rows.find((r) => r.short === 'Law')!.classToday).toBe(true)
    expect(s.rows.find((r) => r.short === 'Adv Acc')!.classToday).toBe(false)
  })
  it('no backlog: the target is just one each', () => {
    const caught = { ...state, subjects: state.subjects.map((x) => ({ ...x, done: 40 })) }
    const s = summarizeBacklog(caught, '2026-12-17')
    expect(s.behind).toBe(0)
    expect(s.target).toBe(3)
  })
  it('push text names the backlog and what is left today', () => {
    expect(backlogMessage('Time for lectures', state, '2026-12-17')).toBe('Time for lectures · Backlog: 18 days behind (Adv Acc 7, Law 6, DT 5) · Today: 4 of 4 lectures left')
  })
  it('stays quiet when there is no backlog and today is done', () => {
    const quiet = { ...state, subjects: state.subjects.map((x) => ({ ...x, done: 40, doneToday: 1 })) }
    expect(backlogMessage('x', quiet, '2026-12-17')).toBeNull()
  })
  it('target met but backlog remains: still says so', () => {
    const met = { ...state, subjects: state.subjects.map((x) => ({ ...x, doneToday: 2 })) }
    expect(backlogMessage('Evening', met, '2026-12-17')).toContain("Today's target is done")
  })
  it('a plain reminder when there is no lecture data', () => {
    expect(backlogMessage('Study', { updatedAt: '', extra: 1, subjects: [] }, '2026-12-17')).toBe('Study')
  })
})
