import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LectureByLecture } from '../pages/Compare'
import { tickLectures } from './actions'
import { lectureUnits, planListImport } from './lectureLists'
import { seedRecords } from './seed'
import { assemble } from './store'

const build = (titles: string[]) => {
  const d = assemble(seedRecords())
  const p = planListImport(d, 'law')
  d.chapters = [...d.chapters.map((c) => p.chapters.find((x) => x.id === c.id) ?? c), ...p.chapters.filter((x) => !d.chapters.some((c) => c.id === x.id))]
  const want = new Set(titles)
  for (const u of lectureUnits(d.chapters.filter((c) => c.subjectId === 'law')))
    for (const part of u.parts) if (want.has(part.lecture.title)) d.chapters = d.chapters.map((c) => (c.id === part.chapter.id ? tickLectures(c, [part.lecture.id], '2026-12-20') : c))
  return d
}
const upTo = (n: number, skip: string[] = []) =>
  lectureUnits(build([]).chapters.filter((c) => c.subjectId === 'law'))
    .slice(0, n)
    .map((u) => u.parts[0].lecture.title)
    .filter((t) => !skip.includes(t))

describe('lecture by lecture', () => {
  it('shows Law 3.1 against 3.2, with 2.11 skipped', () => {
    const me = build(upTo(17))
    const her = build(upTo(18, ['Lecture 2.11 Revision']))
    const html = renderToStaticMarkup(createElement(LectureByLecture, { me: 'Parsh', friendName: 'Purwa', mine: me, theirs: her }))
    expect(html).toContain('Done up to <span class="font-bold">Lecture 3.1</span>')
    expect(html).toContain('Done up to <span class="font-bold">Lecture 3.2</span>')
    expect(html).toContain('Skipped on the way: Lecture 2.11 Revision')
    expect(html).toContain('Lecture 3.2') // in the differences table
  })
})
