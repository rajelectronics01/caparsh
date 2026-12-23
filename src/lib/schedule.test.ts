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
    expect(r.behind).toBe(18)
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
    // Adv Acc lecture 31 is today: 31 lectures through today - 17 watched = 14 behind (one per class day, so 14 days)
    expect(b.aa).toBe(14)
    // DT day 31 is today: 31 - 18 = 13
    expect(b.dt).toBe(13)
    // Law follows the faculty's dated schedule: Day 33 (Lecture 4.10) is today, 33 - 17 = 16
    expect(b.law).toBe(16)
  })
})

describe('Law follows the faculty schedule sheet', () => {
  const d = () => {
    const x = assemble(seedRecords())
    const p = planListImport(x, 'law')
    x.chapters = [...x.chapters.map((c) => p.chapters.find((y) => y.id === c.id) ?? c), ...p.chapters.filter((y) => !x.chapters.some((c) => c.id === y.id))]
    return x
  }
  const law = (data: ReturnType<typeof d>, day: string) => summarize(data, day).daily.find((r) => r.subject.id === 'law')!
  it('77 classes; Day 33 is 4.10 on 23 Dec; 5.1 is Day 34 on 24 Dec', async () => {
    const { LAW_CLASSES } = await import('./data/lawSchedule')
    expect(LAW_CLASSES).toHaveLength(77)
    expect(LAW_CLASSES[32]).toEqual(['2026-12-23', '4.10'])
    expect(LAW_CLASSES[33]).toEqual(['2026-12-24', '5.1'])
    expect(LAW_CLASSES[76]).toEqual(['2027-02-13', '13.3'])
  })
  it('the plan is the 77 classes, with 3.4A + 3.4B as one', () => {
    const r = law(d(), '2026-12-23')
    expect(r.unitsTotal).toBe(77)
    expect(r.todo[0].label).toBe('Lecture 1.1')
    expect(r.todo.find((u) => u.label === 'Lecture 3.4')!.parts).toHaveLength(2)
  })
  it('classes: a Sunday only on 27 Dec, 3 Jan, 10 Jan; none on 1 Jan or 14 Jan', () => {
    const x = d()
    const on = (day: string) => law(x, day).classToday
    expect([on('2026-12-20'), on('2026-12-27'), on('2027-01-01'), on('2027-01-02'), on('2027-01-03'), on('2027-01-10'), on('2027-01-14'), on('2027-01-17')]).toEqual([false, true, false, true, true, true, false, false])
  })
  it('the backlog grows by the classes held, not by calendar days', () => {
    const x = d()
    expect(['2026-12-19', '2026-12-20', '2026-12-21'].map((day) => law(x, day).behind)).toEqual([30, 30, 31]) // 20 Dec is a test day
  })
  it('one tick is one lecture less behind', () => {
    const x = d()
    const before = law(x, '2026-12-23').behind
    const u = law(x, '2026-12-23').todo[0]
    x.chapters = x.chapters.map((c) => (c.id === u.parts[0].chapter.id ? tickLectures(c, [u.parts[0].lecture.id], '2026-12-23') : c))
    expect(law(x, '2026-12-23').behind).toBe(before - 1)
  })
})
