import { useMemo, useState } from 'react'
import { setWatched, tickLectures, toggleLecture } from '../lib/actions'
import { fmtHM, today } from '../lib/dates'
import { lectureUnits, unitDone, unitTitle, watchOrder } from '../lib/lectureLists'
import { num } from './ui'
import type { Chapter } from '../lib/types'
import { Button, Seg, cx } from './ui'

/** A subject's lectures in the order the faculty teaches them, starting at lecture 1, with the next one up front. */
/** Enter where you really are: "I have watched N lectures". Ticks the first N, unticks the rest. */
function FixProgress({ chapters, onSync }: { chapters: Chapter[]; onSync: (cs: Chapter[]) => void }) {
  const units = useMemo(() => lectureUnits(chapters), [chapters])
  const current = units.filter(unitDone).length
  const [open, setOpen] = useState(false)
  const [val, setVal] = useState(String(current))
  const n = Math.max(0, Math.min(units.length, Math.round(num(val))))
  const preview = useMemo(() => setWatched(chapters, n), [chapters, n])
  const last = units[n - 1]
  if (!open)
    return (
      <Button size="sm" onClick={() => (setVal(String(current)), setOpen(true))}>
        Fix my progress
      </Button>
    )
  return (
    <div className="mb-4 border-2 border-ink bg-surface-2 p-3">
      <div className="text-xs font-bold uppercase tracking-wide">How many lectures have you really watched?</div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input aria-label="Lectures watched so far" type="number" min="0" max={units.length} inputMode="numeric" className="inp tnum w-24" value={val} onChange={(e) => setVal(e.target.value)} />
        <span className="text-sm text-ink-2">of {units.length}</span>
        {last && <span className="text-sm">up to <span className="font-bold">{unitTitle(last)}</span></span>}
      </div>
      <p className="mt-2 text-xs text-ink-2" aria-live="polite">
        {preview.ticked === 0 && preview.unticked === 0 ? 'Already matches.' : `This ticks ${preview.ticked} lecture${preview.ticked === 1 ? '' : 's'}${preview.unticked ? ` and unticks ${preview.unticked}` : ''}. Lectures set this way count towards progress and backlog but not towards a day's count.`}
      </p>
      <div className="mt-2 flex gap-2">
        <Button variant="primary" disabled={preview.ticked === 0 && preview.unticked === 0} onClick={() => (onSync(preview.chapters), setOpen(false))}>
          Apply
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

export function WatchOrder({ chapters, onChange, onSync }: { chapters: Chapter[]; onChange: (c: Chapter) => void; onSync?: (cs: Chapter[]) => void }) {
  const [show, setShow] = useState<'next' | 'all'>('next')
  const rows = useMemo(() => watchOrder(chapters), [chapters])
  const next = rows.find((r) => !r.lecture.done)
  // The next lecture is all its parts (Advanced Accounting lecture 01 = Part 1 + Part 2).
  const allUnits = useMemo(() => lectureUnits(chapters), [chapters])
  const unit = useMemo(() => allUnits.find((u) => !unitDone(u)), [allUnits])
  const todo = unit ? unit.parts.filter((p) => !p.lecture.done) : []
  const finishUnit = () => {
    const byChapter = new Map<string, { chapter: (typeof todo)[number]['chapter']; ids: string[] }>()
    for (const p of todo) byChapter.set(p.chapter.id, { chapter: p.chapter, ids: [...(byChapter.get(p.chapter.id)?.ids ?? []), p.lecture.id] })
    for (const { chapter, ids } of byChapter.values()) onChange(tickLectures(chapter, ids, today()))
  }
  const nextTen = rows.filter((r) => !r.lecture.done).slice(0, 10)
  const shown = show === 'next' ? nextTen : rows
  const doneCount = allUnits.filter(unitDone).length

  if (!rows.length) return <p className="p-5 text-sm text-ink-3">No lectures are listed for this subject yet.</p>
  return (
    <div className="p-4">
      {next ? (
        <div className="mb-4 border-2 border-ink bg-[var(--p1)] p-3 text-[var(--on-color)]">
          <div className="text-[11px] font-bold uppercase tracking-widest">Watch next · lecture {unit ? allUnits.indexOf(unit) + 1 : next.n} of {allUnits.length}</div>
          <div className="mt-1 text-lg font-bold leading-tight">{unit ? unitTitle(unit) : next.lecture.title}</div>
          {unit && unit.parts.length > 1 ? (
            <ul className="tnum mt-1 space-y-0.5 text-sm">
              {todo.map((p) => (
                <li key={p.lecture.id}>
                  {p.lecture.title}
                  {p.lecture.minutes > 0 ? ` · ${fmtHM(p.lecture.minutes)}` : ''}
                  {p.lecture.pct ? ` · ${p.lecture.pct}% already watched` : ''}
                </li>
              ))}
            </ul>
          ) : (
            <div className="tnum text-sm">
              {next.chapter.name}
              {next.lecture.minutes > 0 ? ` · ${fmtHM(next.lecture.minutes)}` : ''}
              {next.lecture.pct ? ` · ${next.lecture.pct}% already watched` : ''}
            </div>
          )}
          <Button className="mt-2" variant="primary" onClick={() => (todo.length > 1 ? finishUnit() : onChange(toggleLecture(next.chapter, next.lecture.id)))}>
            {todo.length > 1 ? `Mark whole lecture watched (${todo.length} parts)` : 'Mark watched'}
          </Button>
        </div>
      ) : (
        <p className="mb-4 border-2 border-ink bg-[var(--p4)] p-3 text-sm font-bold text-[var(--on-color)]">All {allUnits.length} lectures watched.</p>
      )}
      {onSync && <FixProgress chapters={chapters} onSync={onSync} />}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="tnum text-sm text-ink-2">
          {doneCount} of {allUnits.length} watched
        </span>
        <Seg
          value={show}
          onChange={setShow}
          options={[
            { id: 'next', label: 'Next 10' },
            { id: 'all', label: `All ${allUnits.length}` },
          ]}
        />
      </div>
      <ul className="divide-y-2 divide-ink border-2 border-ink">
        {shown.map((r) => (
          <li key={`${r.chapter.id}-${r.lecture.id}`} className={cx('flex items-center gap-3 px-3 py-2', r === next && 'bg-surface-2')}>
            <span className="tnum w-9 shrink-0 text-right text-xs text-ink-3">{r.n}</span>
            <input type="checkbox" aria-label={`Watched: ${r.lecture.title}`} checked={r.lecture.done} onChange={() => onChange(toggleLecture(r.chapter, r.lecture.id))} />
            <div className="min-w-0 flex-1">
              <div className={cx('text-sm', r.lecture.done && 'text-ink-3 line-through')}>
                {r.lecture.title}
                {!r.lecture.done && r.lecture.pct ? <span className="ml-2 text-xs font-bold text-accent">{r.lecture.pct}% watched</span> : null}
              </div>
              <div className="truncate text-xs text-ink-3">{r.chapter.name}</div>
            </div>
            <span className="tnum shrink-0 text-xs text-ink-2">{r.lecture.minutes > 0 ? fmtHM(r.lecture.minutes) : '—'}</span>
          </li>
        ))}
        {shown.length === 0 && <li className="px-3 py-3 text-sm text-ink-3">Nothing left to watch.</li>}
      </ul>
    </div>
  )
}
