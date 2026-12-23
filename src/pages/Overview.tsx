import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bars, HBars, Heatmap, type Series } from '../components/charts'
import { useShell } from '../components/Layout'
import { Badge, Card, Empty, pct, Progress, Ring, Seg, Stat, useToast } from '../components/ui'
import { tickLectures } from '../lib/actions'
import { lectureCount, lecturePace, lecturesPerDay, summarize, type DailyLecture } from '../lib/analytics'
import { addDays, fmtDate, fmtDay, fmtShort, today, uid, weekStart } from '../lib/dates'
import { unitTitle } from '../lib/lectureLists'
import { useStore } from '../lib/store'
import { classDays } from '../../supabase/functions/remind/classdays'
import type { Chapter, Session } from '../lib/types'

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

export default function Overview() {
  const { data, sum, user, friends, friendData, refreshFriends, putMany } = useStore()
  const t = today()
  const toast = useToast()
  const { quickLog } = useShell()
  const [range, setRange] = useState<'14' | '30' | '90'>('14')
  const plan = sum.plan
  const active = sum.daily.filter((d) => !d.locked)
  const gstSub = data.subjects.find((x) => x.id === 'gst')
  const gst = useMemo(() => {
    if (!gstSub?.startOn || !gstSub.lectureTargetDate || !gstSub.lectureEstimate) return null
    const days = classDays(gstSub.startOn, gstSub.lectureTargetDate, gstSub.offDays ?? [0])
    return days > 0 ? { n: gstSub.lectureEstimate, start: gstSub.startOn, end: gstSub.lectureTargetDate, perDay: gstSub.lectureEstimate / days } : null
  }, [gstSub])
  const hasLists = active.length > 0
  const log = sum.lectureLog
  const alerts = 'Notification' in window && Notification.permission !== 'granted' && data.settings.reminders.some((r) => r.enabled) ? 'off' : 'ok'
  const started = t >= data.settings.startDate
  const chartSubjects = useMemo(() => data.subjects.filter((s) => log.some((e) => e.subjectId === s.id)), [data.subjects, log])
  const series: Series[] = chartSubjects.map((s) => ({ key: s.id, label: s.short, color: `var(--s${s.slot})` }))
  const daily = useMemo(() => lecturesPerDay(log, chartSubjects, addDays(t, -(Number(range) - 1)), t), [log, chartSubjects, range, t])
  const weekly = useMemo(() => {
    const end = weekStart(t)
    return Array.from({ length: 12 }, (_, i) => {
      const ws = addDays(end, -7 * (11 - i))
      const row: Record<string, string | number> = { week: ws }
      for (const s of chartSubjects) row[s.id] = lectureCount(log, ws, addDays(ws, 6), s.id)
      return row
    })
  }, [log, chartSubjects, t])
  const heat = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of log) m.set(e.date, (m.get(e.date) ?? 0) + e.n)
    return m
  }, [log])
  const heatFrom = [addDays(t, -181), [data.settings.startDate, addDays(t, -111)].sort()[0]].sort()[1]
  const pace = useMemo(() => lecturePace(sum.daily, log, data.settings.examDate, t), [sum.daily, log, data.settings.examDate, t])
  const unitsDone = active.reduce((a, d) => a + d.unitsDone, 0)
  const unitsTotal = active.reduce((a, d) => a + d.unitsTotal, 0)
  const clearBy = plan.daysToClear > 0 ? addDays(t, plan.daysToClear) : null

  // Friends on the home screen: load once, then keep fresh while the page is visible.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') void refreshFriends().catch(() => {})
    }
    tick()
    const id = setInterval(tick, 30000)
    return () => clearInterval(id)
  }, [refreshFriends])
  const board = useMemo(() => {
    const row = (id: string, name: string, s: typeof sum, d: typeof data, me: boolean) => {
      const todays = s.lectureLog.filter((e) => e.date === t)
      const chips = d.subjects.map((x) => ({ short: x.short, slot: x.slot, n: todays.filter((e) => e.subjectId === x.id).reduce((a, e) => a + e.n, 0) })).filter((c) => c.n > 0)
      return { id, name, me, chips, today: s.lecturesToday, week: s.lecturesLast7, behind: s.plan.behind, syllabus: s.comp.overall, streak: s.lectureStreak.current, hasPlan: s.daily.some((x) => !x.locked) }
    }
    const rows = [row('me', user?.name ?? 'You', sum, data, true)]
    for (const f of friends) {
      const fd = friendData[f.id]
      if (fd) rows.push(row(f.id, f.name, summarize(fd, t), fd, false))
    }
    return rows.sort((a, b) => b.week - a.week || b.today - a.today || Number(b.me) - Number(a.me))
  }, [sum, data, friends, friendData, user, t])
  const boardMax = Math.max(...board.map((r) => r.week), 0)

  // One tap: all parts of the subject's next lecture are ticked, dated today, and a lecture entry is saved for the log and friend alerts.
  const markDone = (d: DailyLecture) => {
    if (!d.next) return
    const parts = d.next.parts.filter((p) => !p.lecture.done)
    if (!parts.length) return
    const by = new Map<string, { chapter: Chapter; ids: string[] }>()
    for (const p of parts) by.set(p.chapter.id, { chapter: p.chapter, ids: [...(by.get(p.chapter.id)?.ids ?? []), p.lecture.id] })
    const chapters = [...by.values()].map(({ chapter, ids }) => tickLectures(chapter, ids, t))
    const entry: Session = { id: uid(), date: t, subjectId: d.subject.id, chapterId: parts[0].chapter.id, activity: 'lecture', durationMin: 0, lecturesCompleted: 1, topic: unitTitle(d.next), status: 'completed' }
    putMany([...chapters.map((c) => ({ collection: 'chapters' as const, id: c.id, data: c })), { collection: 'sessions' as const, id: entry.id, data: entry }])
    toast(`${d.subject.short}: ${unitTitle(d.next)} done`)
  }
  const pickLectures = (d: DailyLecture) =>
    quickLog({ subjectId: d.subject.id, activity: 'lecture', lectureKeys: d.next ? d.next.parts.filter((p) => !p.lecture.done).map((p) => `${p.chapter.id}|${p.lecture.id}`) : undefined })

  const dayName = fmtDay(t)
  const sundayNote = !plan.base && hasLists ? 'No class today for any subject.' : active.some((d) => !d.classToday && d.todo.length > 0) ? `${dayName}: only ${active.filter((d) => d.classToday).map((d) => d.subject.short).join(', ') || 'no subject'} ${active.filter((d) => d.classToday).length === 1 ? 'has' : 'have'} class today.` : ''

  return (
    <>
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="hard border-2 border-ink bg-hi p-5 text-hi-ink lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-xs font-bold uppercase tracking-widest">
                Today · {fmtDay(t)} {fmtDate(t)}
              </div>
              <h1 className="mt-1 text-4xl font-bold leading-none sm:text-5xl">Hi, {(user?.name ?? 'there').split(' ')[0]}</h1>
            </div>
            <div className="flex flex-wrap gap-2">
              <span className="tnum border-2 border-ink bg-[var(--p4)] px-2 py-1 text-xs font-bold uppercase text-[var(--on-color)]">{plural(sum.lectureStreak.current, 'day')} in a row</span>
              <span className="tnum border-2 border-ink bg-surface px-2 py-1 text-xs font-bold uppercase text-ink">Best {sum.lectureStreak.best}</span>
            </div>
          </div>
          {hasLists ? (
            <>
              <div className="mt-5 flex flex-wrap items-end gap-x-3 gap-y-1">
                <span className="tnum text-6xl font-bold leading-none sm:text-7xl">
                  {plan.doneToday}
                  <span className="text-4xl sm:text-5xl"> / {plan.target}</span>
                </span>
                <span className="pb-1 text-xl font-bold">lectures today</span>
              </div>
              <div className="mt-3 h-5 border-2 border-ink bg-surface" role="progressbar" aria-label="Lectures today against target" aria-valuenow={plan.doneToday} aria-valuemin={0} aria-valuemax={plan.target}>
                <div className="fill h-full bg-[var(--pink)]" style={{ width: `${plan.target ? Math.min(100, (100 * plan.doneToday) / plan.target) : 0}%`, borderRight: plan.doneToday > 0 && plan.doneToday < plan.target ? '2px solid #0a0a0a' : undefined }} />
              </div>
              <p className="mt-2 text-sm font-medium">
                {!started
                  ? `Preparation starts ${fmtDate(data.settings.startDate)}.`
                  : plan.target === 0
                    ? 'Nothing due today.'
                    : plan.left === 0
                      ? plan.doneToday > plan.target
                        ? 'Target done, and more. That chips away at the backlog.'
                        : 'Target done for today.'
                      : `${plural(plan.left, 'lecture')} to go. ${plan.base} (one per subject with class)${plan.target > plan.base ? ` + ${plan.target - plan.base} to catch up${plan.extraFrom ? `, from ${plan.extraFrom.short}` : ''}` : ''}.`}
              </p>
            </>
          ) : (
            <div className="mt-5">
              <div className="tnum text-6xl font-bold leading-none sm:text-7xl">{sum.lecturesToday}</div>
              <p className="mt-2 text-sm font-medium">
                lectures finished today. Load your lecture lists in the <Link to="/lectures" className="font-bold underline">Lecture Tracker</Link> and this becomes a daily target with a backlog.
              </p>
            </div>
          )}
          <div className="mt-4">
            <button onClick={() => quickLog()} className="press min-h-12 border-2 border-ink bg-ink px-5 text-sm font-bold uppercase tracking-wide text-bg">
              ✓ Mark lectures done
            </button>
          </div>
        </section>
        <section className="hard flex flex-col justify-between border-2 border-ink bg-[var(--p2)] p-5 text-[var(--on-color)]">
          <div className="text-xs font-bold uppercase tracking-widest">Days to the exam</div>
          <div className="tnum text-7xl font-bold leading-none sm:text-8xl">{Math.max(0, sum.daysLeft)}</div>
          <div className="text-sm font-medium">Target {fmtDate(data.settings.examDate)} · both groups</div>
        </section>
      </div>

      {alerts === 'off' && (
        <div className="hard mt-4 flex flex-wrap items-center justify-between gap-3 border-2 border-ink bg-[var(--p5)] px-4 py-3 text-[var(--on-color)]">
          <span className="text-sm font-medium">Reminders are off on this device, so no backlog alerts.</span>
          <Link to="/settings" className="press border-2 border-ink bg-hi px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-hi-ink">
            Turn on alerts
          </Link>
        </div>
      )}

      {hasLists && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card title="Today's lectures" sub={sundayNote || 'One lecture from each subject with class. A lecture with two parts means both parts.'} action={<Link to="/lectures" className="text-sm font-bold underline">Lecture Tracker →</Link>} pad={false}>
            <ul className="divide-y-2 divide-ink">
              {sum.daily.map((d) => {
                const done = d.doneToday.length > 0
                return (
                  <li key={d.subject.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                    <span className="h-10 w-2 shrink-0" style={{ background: `var(--s${d.subject.slot})` }} />
                    <div className="min-w-0 flex-1 basis-48">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold uppercase">{d.subject.short}</span>
                        {d.locked ? <Badge tone="accent">Starts after {d.startsAfterName}</Badge> : done ? <Badge tone="good">Done today</Badge> : d.classToday ? <Badge tone="warn">To do</Badge> : d.todo.length ? <Badge>No class today</Badge> : <Badge tone="good">All watched</Badge>}
                      </div>
                      {d.locked ? (
                        <div className="text-xs text-ink-3">Waiting until {d.startsAfterName} lectures are all watched.</div>
                      ) : (
                        <div className="text-xs text-ink-2">
                          {done && <span>{d.doneToday.map(unitTitle).join(' · ')}</span>}
                          {done && d.next && <span className="text-ink-3"> · next: </span>}
                          {d.next ? unitTitle(d.next) : done ? '' : 'Nothing left.'}
                          {d.next && d.next.parts.filter((p) => !p.lecture.done).length > 1 && <span className="text-ink-3"> · {d.next.parts.filter((p) => !p.lecture.done).length} parts</span>}
                        </div>
                      )}
                      {!d.locked && (
                        <div className="tnum text-[11px] text-ink-3">
                          {d.unitsDone} of {d.unitsTotal} watched
                          {d.behind > 0 ? ` · ${plural(d.behind, 'day')} behind` : ''}
                          {plan.scheduled && d.subject.lectureTargetDate ? ` · finish by ${fmtShort(d.subject.lectureTargetDate)}${d.classToday ? ` · ${plural(d.required, 'lecture')} today` : ''}` : ''}
                        </div>
                      )}
                    </div>
                    {!d.locked && d.next && (
                      <div className="flex shrink-0 items-center gap-2">
                        <button onClick={() => pickLectures(d)} className="press min-h-10 border-2 border-ink bg-surface px-2.5 text-[11px] font-bold uppercase tracking-wide">
                          Pick
                        </button>
                        <button onClick={() => markDone(d)} aria-label={`Mark ${d.subject.short} lecture done`} className="press min-h-10 border-2 border-ink bg-hi px-3 text-xs font-bold uppercase tracking-wide text-hi-ink">
                          ✓ Done
                        </button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
            <div className="tnum border-t-2 border-ink px-4 py-2.5 text-[13px] text-ink-2">
              {plan.doneToday} of {plan.target} done today
              {plan.left > 0 ? ` · ${plural(plan.left, 'lecture')} to go` : ''}
            </div>
          </Card>

          <Card title="Backlog" sub="One lecture per class day for each subject. Sundays are off, except Law." action={<Link to="/lectures" className="text-sm font-bold underline">Fix my progress →</Link>}>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="tnum text-5xl font-bold leading-none">{plan.behind}</div>
                <div className="text-sm font-bold uppercase tracking-wide">{plan.behind === 1 ? 'day behind' : 'days behind'} in total</div>
              </div>
              {plan.behind > 0 ? (
                <div className="max-w-[16rem] text-right text-[13px] text-ink-2">
                  {plan.scheduled ? (
                    <>
                      Today's target is <span className="font-bold">{plan.target}</span>: lectures left ÷ class days left to each date.
                    </>
                  ) : (
                    <>
                      At <span className="font-bold">{plan.target}</span> a day (the plan + {plan.extra}) you clear it in <span className="tnum font-bold">{plan.daysToClear}</span> days
                      {clearBy ? `, by ${fmtDate(clearBy)}` : ''}.
                    </>
                  )}
                </div>
              ) : (
                <Badge tone="good">No backlog</Badge>
              )}
            </div>
            <ul className="mt-4 space-y-3">
              {active.map((d) => (
                <li key={d.subject.id}>
                  <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                    <span className="inline-flex items-center gap-2 font-bold uppercase">
                      <span className="size-2.5" style={{ background: `var(--s${d.subject.slot})` }} />
                      {d.subject.short}
                    </span>
                    <span className="tnum">
                      <span className={d.behind > 0 ? 'font-bold text-bad' : 'font-bold'}>{plural(d.behind, 'day')}</span>
                      <span className="text-ink-3"> behind · {d.unitsDone}/{d.unitsTotal}</span>
                    </span>
                  </div>
                  <Progress value={d.unitsTotal ? (100 * d.unitsDone) / d.unitsTotal : 0} color={`var(--s${d.subject.slot})`} className="h-2!" />
                </li>
              ))}
            </ul>
            {gst && (
              <p className="tnum mt-3 border-t-2 border-ink pt-2 text-xs text-ink-2">
                GST: about {gst.n} lectures from {fmtShort(gst.start)} to {fmtShort(gst.end)} is {gst.perDay.toFixed(1)} a class day, on top of whatever Adv Acc and Law still need then.
              </p>
            )}
            <p className="mt-3 text-xs text-ink-3">{plan.scheduled ? 'Dates are your faculty schedule (change them on the Subjects page).' : `The extra lecture a day is a setting (${plan.extra} now); change it in Settings.`} Sunday counts for Law only, so Adv Acc and DT are not behind for Sundays.</p>
          </Card>
        </div>
      )}

      <Card className="mt-4" title={friends.length ? 'You vs friends' : 'Study with a friend'} sub={friends.length ? 'Ranked by lectures in the last 7 days · refreshes every 30 seconds' : undefined} action={<Link to="/compare" className="text-sm font-bold underline">{friends.length ? 'Full comparison →' : 'Add a friend →'}</Link>} pad={false}>
        {board.length < 2 ? (
          <p className="p-5 text-sm text-ink-3">{friends.length ? 'Loading your friend’s numbers…' : 'Link a friend with their code and both of your numbers appear here, side by side.'}</p>
        ) : (
          <ul className="divide-y-2 divide-ink">
            {board.map((r, i) => (
              <li key={r.id} className={`grid grid-cols-[2rem_1fr] items-center gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[2rem_9rem_1fr_auto] ${r.me ? 'bg-[var(--p1)] text-[var(--on-color)]' : ''}`}>
                <span className="tnum text-2xl font-bold">{i + 1}</span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold uppercase">
                    {r.name}
                    {r.me ? ' (you)' : ''}
                  </span>
                  <span className="tnum block text-xs">{plural(r.streak, 'day')} in a row</span>
                </span>
                <div className="col-span-2 sm:col-span-1">
                  <div className="h-4 border-2 border-ink bg-surface">
                    <div className="fill h-full" style={{ width: `${boardMax ? (100 * r.week) / boardMax : 0}%`, background: r.me ? 'var(--pink)' : 'var(--p3)' }} />
                  </div>
                </div>
                <dl className="tnum col-span-2 grid grid-cols-3 gap-x-4 text-right text-xs sm:col-span-1">
                  <div>
                    <dt className="font-sans text-[10px] font-bold uppercase tracking-wide opacity-70">Today</dt>
                    <dd className="text-sm font-bold">{r.today}</dd>
                  </div>
                  <div>
                    <dt className="font-sans text-[10px] font-bold uppercase tracking-wide opacity-70">7 days</dt>
                    <dd className="text-sm font-bold">{r.week}</dd>
                  </div>
                  <div>
                    <dt className="font-sans text-[10px] font-bold uppercase tracking-wide opacity-70">Behind</dt>
                    <dd className="text-sm font-bold">{r.hasPlan ? r.behind : '—'}</dd>
                  </div>
                </dl>
                <div className="col-span-2 flex flex-wrap gap-2 sm:col-span-4 sm:pl-11">
                  {r.chips.length ? (
                    r.chips.map((c) => (
                      <span key={c.short} className="inline-flex items-stretch border-2 border-ink bg-surface text-xs text-ink">
                        <span className="w-2" style={{ background: `var(--s${c.slot})` }} />
                        <span className="px-2 py-1">
                          <span className="font-bold uppercase">{c.short}</span> <span className="tnum">{plural(c.n, 'lecture')} today</span>
                        </span>
                      </span>
                    ))
                  ) : (
                    <span className="text-sm opacity-75">No lectures finished today yet</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Today" value={hasLists ? `${plan.doneToday} / ${plan.target}` : sum.lecturesToday} hint="lectures" tone={hasLists && plan.left === 0 && plan.target > 0 ? 'good' : undefined} />
        <Stat label="Last 7 days" value={sum.lecturesLast7} hint="lectures" />
        <Stat label="Watched" value={hasLists ? unitsDone : sum.lecturesTotalDone} hint={hasLists ? `of ${unitsTotal} lectures` : 'lecture recordings'} />
        <Stat label="Left" value={hasLists ? unitsTotal - unitsDone : sum.lecturesLeft} hint="lectures to watch" />
        <Stat label="Behind" value={plan.behind} hint="days of backlog" tone={plan.behind ? 'warn' : 'good'} />
        <Stat label="Chapters done" value={sum.completed} hint={`of ${sum.cs.length}`} tone={sum.completed ? 'good' : undefined} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="Lectures per day" sub="By subject" className="lg:col-span-2" action={<Seg value={range} onChange={setRange} options={[{ id: '14', label: '14 days' }, { id: '30', label: '30 days' }, { id: '90', label: '90 days' }]} />}>
          <Bars data={daily} xKey="date" series={series} stacked fmtX={fmtShort} fmtLabel={fmtDate} fmtValue={(v) => `${v}`} refY={active.length || undefined} refLabel={`Plan ${active.length}`} empty={<Empty title="No lectures yet">Mark a lecture done and this fills in.</Empty>} />
        </Card>
        <Card title="Subject-wise progress" sub="Lectures watched">
          <HBars
            max={100}
            fmt={pct}
            rows={sum.daily.filter((d) => !d.locked).map((d) => ({ key: d.subject.id, label: d.subject.short, value: d.unitsTotal ? (100 * d.unitsDone) / d.unitsTotal : 0, color: `var(--s${d.subject.slot})`, note: `${d.unitsDone} of ${d.unitsTotal} lectures` }))}
            empty={<Empty title="No lecture lists yet">Load your lecture lists in the Lecture Tracker.</Empty>}
          />
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {pace.length > 0 && (
          <Card title="Pace" sub="At your last 14 days, against what the exam date needs">
            <ul className="space-y-3 text-sm">
              {pace.map((p) => (
                <li key={p.subject.id}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="inline-flex items-center gap-2 font-bold uppercase">
                      <span className="size-2.5" style={{ background: `var(--s${p.subject.slot})` }} />
                      {p.subject.short}
                    </span>
                    <span className="tnum text-ink-2">{p.left === 0 ? 'All watched' : p.finish ? `finishes ${fmtDate(p.finish)}` : 'no pace yet'}</span>
                  </div>
                  <div className="tnum text-xs text-ink-3">
                    {p.left} left · {p.perDay.toFixed(2)} a day recently · needs {p.needed.toFixed(2)} a class day{p.onTime === false ? ' · after the exam' : ''}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Card title="Weekly lectures" sub="Last 12 weeks, week starting Monday">
          <Bars data={weekly} xKey="week" series={series} stacked fmtX={fmtShort} fmtLabel={(w) => `Week of ${fmtDate(w)}`} fmtValue={(v) => `${v}`} empty={<Empty title="No lectures yet" />} />
        </Card>
        <Card title="Syllabus" sub="Chapters done, by lectures watched">
          <div className="flex items-center gap-5">
            <Ring value={sum.comp.overall} size={112} sub="done" />
            <div className="w-full flex-1 space-y-3">
              {[
                { label: 'Group 1', v: sum.comp.g1 },
                { label: 'Group 2', v: sum.comp.g2 },
              ].map((r) => (
                <div key={r.label}>
                  <div className="mb-1 flex justify-between text-[13px]">
                    <span className="font-bold uppercase tracking-wide">{r.label}</span>
                    <span className="tnum font-bold">{r.v.toFixed(1)}%</span>
                  </div>
                  <Progress value={r.v} />
                </div>
              ))}
            </div>
          </div>
        </Card>
        <Card title="Consistency" sub="Each square is a day; darker means more lectures">
          <Heatmap minutes={heat} from={heatFrom} to={t} kind="lectures" />
        </Card>
      </div>
    </>
  )
}
