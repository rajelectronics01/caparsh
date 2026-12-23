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
    expect(r.behind).toBe(16)
  })
  it('a finished subject asks for nothing', () => {
    const r = scheduleRow({ ...state().subjects[2], done: 63 }, '2026-12-24')
    expect([r.behind, r.required]).toEqual([0, 0])
  })
  it('the push names what is left per subject', () => {
    expect(backlogMessage('Time', state(), '2026-12-23')).toContain('Today: 5 of 5 lectures left (Adv Acc 1, Law 2, DT 2)')
  })
})
