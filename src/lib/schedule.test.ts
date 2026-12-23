import { describe, expect, it } from 'vitest'
import { backlogMessage, scheduleRow, summarizeBacklog, type AlertState } from '../../supabase/functions/remind/backlog'

const base = { since: '2026-11-16', doneDate: '2026-12-23' }
const state = (doneToday = 0): AlertState => ({
  updatedAt: '', extra: 1,
  subjects: [
    { ...base, id: 'aa', short: 'Adv Acc', off: [0], done: 17, total: 86, doneToday: 0, deadline: '2027-02-20' },
    { ...base, id: 'law', short: 'Law', off: [], done: 17, total: 94, doneToday: 0, deadline: '2027-02-10' },
    { ...base, id: 'dt', short: 'DT', off: [0], done: 18, total: 63, doneToday, deadline: '2027-01-20' },
  ],
})

describe('finish-by dates', () => {
  it('needs lectures left divided by class days left', () => {
    const s = summarizeBacklog(state(), '2026-12-23')
    // AA: 69 left / 52 class days; Law: 77 / 50; DT: 63-18 = 45 left / 25
    expect(s.rows.map((r) => [r.id, r.daysLeft, r.required])).toEqual([['aa', 52, 1], ['law', 50, 2], ['dt', 25, 2]])
    expect(s.target).toBe(5)
    expect(s.scheduled).toBe(true)
  })
  it('a subject done early does not hide the others', () => {
    const s = summarizeBacklog(state(3), '2026-12-23')
    expect(s.doneToday).toBe(3)
    expect(s.left).toBe(3) // AA 1 + Law 2; DT's 3 are more than its 2
  })
  it('Sunday only asks for Law', () => {
    const s = summarizeBacklog(state(), '2026-12-27')
    expect(s.rows.map((r) => r.required)).toEqual([0, 2, 0])
  })
  it('days behind follow the straight line to the date', () => {
    const r = scheduleRow(state().subjects[2], '2026-12-23')
    expect(r.behind).toBe(15)
  })
  it('lectures watched today count: more watched is never more behind', () => {
    const a = scheduleRow({ ...state().subjects[2], done: 18, doneToday: 3 }, '2026-12-23') // 3 today
    const b = scheduleRow({ ...state().subjects[2], done: 16, doneToday: 0 }, '2026-12-23') // 2 fewer
    expect(a.behindLectures).toBe(b.behindLectures - 2)
    expect(a.behind).toBeLessThanOrEqual(b.behind)
  })
  it('a finished subject asks for nothing', () => {
    const r = scheduleRow({ ...state().subjects[2], done: 63 }, '2026-12-24')
    expect([r.behind, r.required]).toEqual([0, 0])
  })
  it('the push names what is left per subject', () => {
    expect(backlogMessage('Time', state(), '2026-12-23')).toContain('Today: 5 of 5 lectures left (Adv Acc 1, Law 2, DT 2)')
  })
})

import { tickLectures } from './actions'
import { summarize } from './analytics'
import { lectureUnits, planListImport } from './lectureLists'
import { seedRecords } from './seed'
import { assemble } from './store'

describe('the faculty position (23 Dec: Adv Acc lecture 31, DT day 31; Law 5.1 starts tomorrow)', () => {
  const build = () => {
    const d = assemble(seedRecords())
    for (const k of ['aa', 'law', 'dt'] as const) {
      const p = planListImport(d, k)
      d.chapters = [...d.chapters.map((c) => p.chapters.find((x) => x.id === c.id) ?? c), ...p.chapters.filter((x) => !d.chapters.some((c) => c.id === x.id))]
    }
    d.subjects = d.subjects.map((s) => (s.id === 'aa' ? { ...s, scheduleAt: { date: '2026-12-23', unit: 'Lecture 31' } } : s.id === 'dt' ? { ...s, scheduleAt: { date: '2026-12-23', unit: 'Day 31' } } : s.id === 'law' ? { ...s, scheduleAt: { date: '2026-12-24', unit: 'Lecture 5.1' } } : s))
    const watch = (sid: string, n: number, date: string) => {
      const ids = new Map<string, string[]>()
      for (const u of lectureUnits(d.chapters.filter((c) => c.subjectId === sid)).slice(0, n)) for (const p of u.parts) ids.set(p.chapter.id, [...(ids.get(p.chapter.id) ?? []), p.lecture.id])
      d.chapters = d.chapters.map((c) => (ids.has(c.id) ? tickLectures(c, ids.get(c.id)!, date) : c))
    }
    watch('aa', 17, '2026-12-01'); watch('law', 17, '2026-12-01'); watch('dt', 18, '2026-12-01')
    return d
  }
  it('the anchors land on the right lectures', () => {
    const r = summarize(build(), '2026-12-23').daily
    const a = (id: string) => r.find((x) => x.subject.id === id)!.anchor
    expect(a('aa')).toEqual({ date: '2026-12-23', before: 30 })
    expect(a('dt')).toEqual({ date: '2026-12-23', before: 30 })
    expect(a('law')!.date).toBe('2026-12-24')
    expect(a('law')!.before).toBeGreaterThan(30)
  })
  it('days behind the faculty', () => {
    const r = summarize(build(), '2026-12-23').daily
    const b = Object.fromEntries(r.map((x) => [x.subject.id, x.behind]))
    // Adv Acc: 30 due before today, 17 done = 13 lectures, at 56 left over 52 class days (1.08 a day) -> 12 days
    expect(b.aa).toBe(12)
    // DT: 30 due, 18 done = 12 lectures, at 33 left over 25 class days (1.32 a day) -> 9 days
    expect(b.dt).toBe(9)
    // Law: everything before 5.1 is due by the end of today, one lecture a day back from tomorrow
    expect(b.law).toBeGreaterThan(10)
  })
})
