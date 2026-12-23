import { useEffect, useMemo, useState } from 'react'
import { HBars } from '../components/charts'
import { Badge, Button, Card, Empty, Field, PageHeader, Seg, useToast } from '../components/ui'
import { lectureCount, lecturesFinishedOn, summarize } from '../lib/analytics'
import { backend } from '../lib/backend'
import { addDays, fmtDate, fmtDay, fmtShort, today } from '../lib/dates'
import { lectureUnits, unitDone, unitDoneOn, unitTitle, type LectureUnit } from '../lib/lectureLists'
import { useStore } from '../lib/store'
import type { Data } from '../lib/types'

/** Which lecture each of you is on, and lecture by lecture where you differ. */
export function LectureByLecture({ me, friendName, mine, theirs }: { me: string; friendName: string; mine: Data; theirs: Data }) {
  const subjects = mine.subjects.filter((s) => s.group === 1 && mine.chapters.some((c) => c.subjectId === s.id && c.lectures?.length))
  const [sid, setSid] = useState(subjects[0]?.id ?? '')
  const [mode, setMode] = useState<'diff' | 'all'>('diff')
  const subject = subjects.find((s) => s.id === sid) ?? subjects[0]
  const view = useMemo(() => {
    if (!subject) return null
    const a = lectureUnits(mine.chapters.filter((c) => c.subjectId === subject.id))
    const bMap = new Map(lectureUnits(theirs.chapters.filter((c) => c.subjectId === subject.id)).map((u) => [u.key, u]))
    const rows = a.map((u) => ({ key: u.key, title: unitTitle(u), a: u, b: bMap.get(u.key) }))
    const where = (pick: (r: (typeof rows)[number]) => LectureUnit | undefined) => {
      const done = rows.filter((r) => { const u = pick(r); return u && unitDone(u) })
      const next = rows.find((r) => { const u = pick(r); return !u || !unitDone(u) })
      const lastIdx = done.length ? rows.indexOf(done[done.length - 1]) : -1
      const skipped = rows.slice(0, lastIdx + 1).filter((r) => { const u = pick(r); return !u || !unitDone(u) })
      return { last: done.length ? done[done.length - 1] : null, next, skipped, count: done.length }
    }
    return { rows, you: where((r) => r.a), them: where((r) => r.b) }
  }, [mine.chapters, theirs.chapters, subject])
  if (!subject || !view) return null
  const shown = mode === 'all' ? view.rows : view.rows.filter((r) => unitDone(r.a) !== (r.b ? unitDone(r.b) : false))
  const mark = (u: LectureUnit | undefined) => (u && unitDone(u) ? <span className="font-bold">✓{unitDoneOn(u) ? <span className="ml-1 text-[11px] font-normal text-ink-3">{fmtShort(unitDoneOn(u)!)}</span> : null}</span> : <span className="text-ink-3">·</span>)
  const line = (name: string, w: typeof view.you, color: string) => (
    <div className="border-2 border-ink p-3" style={{ borderLeftWidth: 8, borderLeftColor: color }}>
      <div className="text-[11px] font-bold uppercase tracking-wide">{name}</div>
      <div className="text-sm">
        {w.last ? (
          <>
            Done up to <span className="font-bold">{w.last.title}</span>
          </>
        ) : (
          'Nothing watched yet'
        )}
      </div>
      <div className="text-sm text-ink-2">
        Next in order: <span className="font-bold">{w.next ? w.next.title : 'all watched'}</span>
      </div>
      {w.skipped.length > 0 && <div className="text-xs text-bad">Skipped on the way: {w.skipped.slice(0, 4).map((r) => r.title).join(', ')}{w.skipped.length > 4 ? ` +${w.skipped.length - 4} more` : ''}</div>}
    </div>
  )
  return (
    <Card className="mt-4" title="Lecture by lecture" sub="Which lecture each of you is on" action={<Seg value={mode} onChange={setMode} options={[{ id: 'diff', label: 'Differences' }, { id: 'all', label: 'All' }]} />}>
      <div className="mb-3 flex flex-wrap gap-2">
        {subjects.map((s) => (
          <button key={s.id} onClick={() => setSid(s.id)} className={`press border-2 border-ink px-3 py-1.5 text-xs font-bold uppercase tracking-wide ${s.id === subject.id ? 'bg-ink text-bg' : 'bg-surface'}`}>
            {s.short}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {line(`${me} · ${view.you.count} watched`, view.you, 'var(--pink)')}
        {line(`${friendName} · ${view.them.count} watched`, view.them, 'var(--p3)')}
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[22rem] text-left text-sm">
          <thead>
            <tr className="border-b-2 border-ink text-[11px] font-bold uppercase tracking-wide">
              <th className="py-2 pr-3">Lecture</th>
              <th className="px-3 py-2">{me}</th>
              <th className="px-3 py-2">{friendName}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.key} className="border-b border-ink/30">
                <td className="py-2 pr-3">{r.title}</td>
                <td className="tnum px-3 py-2">{mark(r.a)}</td>
                <td className="tnum px-3 py-2">{mark(r.b)}</td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={3} className="py-4 text-ink-3">
                  You are level on every lecture of this subject.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

export function LinkFriend() {
  const { user, refreshFriends } = useStore()
  const toast = useToast()
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const link = async () => {
    if (!user || !code.trim()) return
    setErr('')
    setBusy(true)
    try {
      await backend.linkFriend(user.id, code)
      await refreshFriends()
      setCode('')
      toast('Friend linked')
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-ink-2">Your friend code</span>
        <code className="tnum rounded-lg bg-surface-2 px-3 py-1.5 text-base font-semibold tracking-widest">{user?.code}</code>
        <Button size="sm" onClick={() => void navigator.clipboard?.writeText(user?.code ?? '').then(() => toast('Code copied'))}>
          Copy
        </Button>
      </div>
      <p className="mt-2 text-[13px] text-ink-3">Your friend creates their own account, then either of you enters the other's code. Linking lets each of you see the other's progress. Neither can edit the other's data.</p>
      <div className="mt-4 flex flex-wrap items-end gap-2">
        <Field label="Friend's code" className="w-44">
          <input className="inp uppercase tracking-widest" maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} />
        </Field>
        <Button variant="primary" disabled={busy || !code.trim()} onClick={() => void link()}>
          Link friend
        </Button>
      </div>
      {err && (
        <p role="alert" className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">
          {err}
        </p>
      )}
    </div>
  )
}

type Range = 'today' | '7' | '30' | 'all'
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

/** Lectures one person finished on a day, by subject. */
function DayLectures({ d, date }: { d: Data; date: string }) {
  const rows = lecturesFinishedOn(d, date)
  if (!rows.length) return <p className="text-sm text-ink-3">No lectures finished this day.</p>
  return (
    <ul className="divide-y-2 divide-ink border-2 border-ink">
      {rows.map((r, i) => (
        <li key={i} className="flex items-stretch bg-surface text-ink">
          <span className="w-3 shrink-0" style={{ background: `var(--s${r.subject.slot})` }} />
          <div className="min-w-0 flex-1 px-3 py-2">
            <div className="text-sm font-bold uppercase">{r.subject.short}</div>
            <div className="text-sm">{r.title}</div>
          </div>
        </li>
      ))}
    </ul>
  )
}

export default function Compare() {
  const { user, data, sum, friends, friendData, refreshFriends } = useStore()
  const t = today()
  const [fid, setFid] = useState('')
  const [loading, setLoading] = useState(true)
  const [range, setRange] = useState<Range>('7')
  const [date, setDate] = useState(t)
  useEffect(() => {
    refreshFriends()
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [refreshFriends])
  // Realtime pushes changes when the connection allows it; this keeps the screen current when it does not.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') void refreshFriends().catch(() => {})
    }
    const id = setInterval(tick, 15000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [refreshFriends])
  const friend = friends.find((f) => f.id === fid) ?? friends[0]
  const fd = friend ? friendData[friend.id] : undefined
  const fs = useMemo(() => (fd ? summarize(fd, t) : null), [fd, t])

  if (!friend)
    return (
      <>
        <PageHeader title="Compare" sub="You and a friend, side by side." />
        <Card title="Link a friend">{loading ? <p className="text-sm text-ink-3">Checking for linked friends…</p> : <LinkFriend />}</Card>
      </>
    )
  if (!fs || !fd)
    return (
      <>
        <PageHeader title="Compare" />
        <Card>
          <p className="text-sm text-ink-3">Loading {friend.name}&apos;s data…</p>
        </Card>
      </>
    )

  const me = user?.name ?? 'Me'
  const from = range === 'today' ? t : range === '7' ? addDays(t, -6) : range === '30' ? addDays(t, -29) : '0000-01-01'
  const rows = data.subjects
    .map((s) => ({ subject: s, a: lectureCount(sum.lectureLog, from, t, s.id), b: lectureCount(fs.lectureLog, from, t, s.id) }))
    .filter((r) => r.a > 0 || r.b > 0)
  const totalA = rows.reduce((x, r) => x + r.a, 0)
  const totalB = rows.reduce((x, r) => x + r.b, 0)
  const unitsOf = (s: typeof sum) => {
    const act = s.daily.filter((d) => !d.locked)
    return { done: act.reduce((a, d) => a + d.unitsDone, 0), total: act.reduce((a, d) => a + d.unitsTotal, 0), has: act.length > 0 }
  }
  const weekFrom = addDays(t, -6)
  const sideOf = (s: typeof sum, id: string) => {
    const d = s.daily.find((x) => x.subject.id === id)
    return d && !d.locked ? { ...d, week: lectureCount(s.lectureLog, weekFrom, t, id) } : null
  }
  const perSubject = data.subjects
    .filter((x) => x.group === 1)
    .map((subject) => ({ subject, a: sideOf(sum, subject.id), b: sideOf(fs, subject.id) }))
    .filter((r) => r.a || r.b)
  const cards = [
    { name: me, you: true, s: sum, color: 'var(--p1)' },
    { name: friend.name, you: false, s: fs, color: 'var(--p3)' },
  ]
  const lead = cards[0].s.lecturesLast7 === cards[1].s.lecturesLast7 ? null : cards[0].s.lecturesLast7 > cards[1].s.lecturesLast7 ? 0 : 1
  const legend = (
    <div className="mb-3 flex flex-wrap gap-4 text-[12.5px] font-bold uppercase">
      <span className="inline-flex items-center gap-1.5">
        <span className="size-3 border-2 border-ink" style={{ background: 'var(--pink)' }} />
        {me}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="size-3 border-2 border-ink" style={{ background: 'var(--p3)' }} />
        {friend.name}
      </span>
    </div>
  )

  return (
    <>
      <PageHeader title="Compare" sub={`You and ${friend.name}, by lectures. Updates by itself every 15 seconds.`}>
        {friends.length > 1 && (
          <select className="inp w-auto!" aria-label="Friend" value={friend.id} onChange={(e) => setFid(e.target.value)}>
            {friends.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        )}
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-2">
        {cards.map((c, i) => {
          const u = unitsOf(c.s)
          return (
            <section key={i} className="hard border-2 border-ink p-4 text-[var(--on-color)]" style={{ background: c.color }}>
              <div className="flex items-start justify-between gap-2">
                <h2 className="truncate text-lg font-bold">
                  {c.name}
                  {c.you ? ' (you)' : ''}
                </h2>
                {lead === i && <Badge tone="good">Ahead this week</Badge>}
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-3">
                {[
                  ['Today', u.has ? `${c.s.plan.doneToday} / ${c.s.plan.target}` : `${c.s.lecturesToday}`],
                  ['Last 7 days', `${c.s.lecturesLast7}`],
                  ['Days in a row', `${c.s.lectureStreak.current}`],
                  ['Behind', u.has ? plural(c.s.plan.behind, 'day') : '—'],
                  ['Watched', u.has ? `${u.done} of ${u.total}` : `${c.s.lecturesTotalDone}`],
                  ['Syllabus', `${c.s.comp.overall.toFixed(1)}%`],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-[11px] font-bold uppercase tracking-wide opacity-75">{k}</dt>
                    <dd className="tnum text-xl font-bold">{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )
        })}
      </div>

      <Card className="mt-4" title="Subject by subject" sub="Watched, backlog and today's lectures for each subject" pad={false}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <thead>
              <tr className="border-b-2 border-ink text-[11px] font-bold uppercase tracking-wide">
                <th className="px-4 py-2">Subject</th>
                {cards.map((c, i) => (
                  <th key={i} className="px-3 py-2">
                    <span className="inline-block size-2.5 border border-ink align-middle" style={{ background: i ? 'var(--p3)' : 'var(--pink)' }} /> {c.you ? 'You' : c.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {perSubject.map((r) => (
                <tr key={r.subject.id} className="border-b border-ink/30 align-top last:border-0">
                  <td className="px-4 py-3 font-bold uppercase">
                    <span className="mr-2 inline-block size-2.5" style={{ background: `var(--s${r.subject.slot})` }} />
                    {r.subject.short}
                  </td>
                  {[r.a, r.b].map((x, i) => (
                    <td key={i} className="tnum px-3 py-3">
                      {x ? (
                        <>
                          <div className="font-bold">
                            {x.unitsDone} / {x.unitsTotal}
                          </div>
                          <div className={x.behind > 0 ? 'text-bad' : 'text-ink-3'}>{x.behind > 0 ? `${plural(x.behind, 'day')} behind · ${plural(x.behindLectures, 'lecture')}` : 'on track'}</div>
                          <div className="text-ink-3">
                            today {x.doneToday.length}
                            {x.classToday ? ` of ${x.required}` : ' · no class'}
                          </div>
                          <div className="text-ink-3">last 7 days {x.week}</div>
                        </>
                      ) : (
                        <span className="text-ink-3">—</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <LectureByLecture me={me} friendName={friend.name} mine={data} theirs={fd} />

      <Card className="mt-4" title="Lectures by subject" sub={`${me} ${totalA} · ${friend.name} ${totalB}`} action={<Seg value={range} onChange={setRange} options={[{ id: 'today', label: 'Today' }, { id: '7', label: '7 days' }, { id: '30', label: '30 days' }, { id: 'all', label: 'All' }]} />}>
        {legend}
        <HBars
          fmt={(v) => `${v}`}
          rows={rows.map((r) => ({ key: r.subject.id, label: r.subject.short, value: r.a, color: 'var(--pink)', value2: r.b, color2: 'var(--p3)' }))}
          empty={<Empty title="No lectures finished in this period">Neither of you has finished a lecture {range === 'today' ? 'today' : 'in this range'} yet.</Empty>}
        />
      </Card>

      <Card className="mt-4" title="Lecture log" sub="Who finished which lectures">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Button aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}>
            ←
          </Button>
          <input type="date" aria-label="Date" className="inp w-auto!" value={date} max={t} onChange={(e) => e.target.value && setDate(e.target.value)} />
          <Button aria-label="Next day" disabled={date >= t} onClick={() => setDate(addDays(date, 1))}>
            →
          </Button>
          {date !== t && (
            <Button variant="ghost" onClick={() => setDate(t)}>
              Today
            </Button>
          )}
          <span className="text-sm font-bold">
            {fmtDay(date)}, {fmtDate(date)}
          </span>
        </div>
        <div className="grid gap-6 md:grid-cols-2">
          {[
            { name: me + ' (you)', d: data },
            { name: friend.name, d: fd },
          ].map((c) => (
            <div key={c.name}>
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <h3 className="truncate text-sm font-bold">{c.name}</h3>
                <span className="tnum text-lg font-bold">{plural(lecturesFinishedOn(c.d, date).length, 'lecture')}</span>
              </div>
              <DayLectures d={c.d} date={date} />
            </div>
          ))}
        </div>
      </Card>
    </>
  )
}
