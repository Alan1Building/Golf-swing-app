/**
 * The session summary: the first thing people see after an analysis.
 *
 * One calm page before any tools: a movement score for the day, the one or
 * two things to work on, the best rep next to the rep most worth working on,
 * how the ground-up wave held up across every drive, and the games and
 * rallies to step into. Everything follows the player picked as "me" when
 * there is one, and the best-tracked player otherwise.
 */
import { ArrowRight, Footprints, LoaderCircle, Play, Sparkles, Sprout, Target, UserRound, Waves } from 'lucide-react'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { sessionFocus } from '../lib/coaching'
import { chainRead, GROUP_SHORT, groundRead, mergeReports, movementScore, pickReps, type ClipReport, type Rep, type RepPair } from '../lib/sessionSummary'
import { verdictOf } from '../lib/sequencing'
import { derive, restoreAnalysis, type Derived } from './analysis'
import { useCloud } from './cloudContext'
import { useWorkspace } from './context'
import { formatDay, formatTime } from './format'
import { clipLength, type Clip, type State } from './model'
import RepPreview from './RepPreview'
import SequenceGraph, { VerdictChip } from './SequenceGraph'
import DrillBox from './DrillBox'
import { FixCard } from './SummaryBar'
import HighlightsBlock from './reel/HighlightsBlock'

type SessionGroup = { key: string; title: string; kind: 'cloud' | 'screen' | 'clip'; clips: Clip[]; at: number }

const analysed = (c: Clip) => c.analysis.status === 'done' || c.analysis.status === 'stored' || (c.analysis.status === 'running' && c.analysis.progress >= 1)

/** The sessions there are to sum up: each full session from the cloud, the clips on screen, or the latest clip. */
function sessionGroups(state: State, names: Record<string, string>): SessionGroup[] {
  const groups: SessionGroup[] = []
  const done = state.clips.filter(analysed)
  for (const c of done) {
    if (!c.session) continue
    const key = `cloud:${c.session.id}`
    let g = groups.find((x) => x.key === key)
    if (!g) groups.push((g = { key, title: names[c.session.id] ?? state.sources[c.sourceId]?.name ?? 'Full session', kind: 'cloud', clips: [], at: 0 }))
    g.clips.push(c)
    g.at = Math.max(g.at, c.createdAt + c.session.rally)
  }
  for (const g of groups) g.clips.sort((a, b) => a.session!.rally - b.session!.rally)
  const seen = new Set<string>()
  const onScreen = state.panes
    .slice(0, state.layout)
    .map((p) => done.find((c) => c.id === p.clipId && !c.session))
    .filter((c): c is Clip => !!c && !seen.has(c.id) && !!seen.add(c.id))
  if (onScreen.length) {
    groups.push({
      key: 'screen',
      title: onScreen.length === 1 ? onScreen[0].name : `${onScreen.length} clips on screen`,
      kind: 'screen',
      clips: onScreen,
      at: Math.max(...onScreen.map((c) => c.createdAt)),
    })
  } else {
    const latest = done.filter((c) => !c.session).sort((a, b) => b.createdAt - a.createdAt)[0]
    if (latest) groups.push({ key: `clip:${latest.id}`, title: latest.name, kind: 'clip', clips: [latest], at: latest.createdAt })
  }
  return groups.sort((a, b) => b.at - a.at)
}

type Row = { clip: Clip; derived: Derived | null }

export default function SessionView() {
  const ws = useWorkspace()
  const { state, dispatch } = ws
  const { records } = useCloud()
  const names = useMemo(() => Object.fromEntries(records.filter((r) => r.id).map((r) => [r.id!, r.name])), [records])
  const groups = useMemo(() => sessionGroups(state, names), [state, names])
  const [picked, setPicked] = useState<string | null>(null)
  const activeSession = ws.activeClip?.session?.id
  const group =
    groups.find((g) => g.key === picked) ??
    groups.find((g) => g.key === `cloud:${activeSession}`) ??
    groups.find((g) => g.kind === 'screen') ??
    groups[0] ??
    null

  // The videos behind this page stop while it's showing.
  const { pause } = ws
  useEffect(() => pause(), [pause])

  // Read saved analyses for the session's clips from this device.
  useEffect(() => {
    if (!group) return
    for (const c of group.clips) if (c.analysis.status === 'stored') void restoreAnalysis(c, dispatch)
  }, [group, dispatch])

  const rows: Row[] = useMemo(
    () => (group?.clips ?? []).map((clip) => ({ clip, derived: clip.analysis.status === 'done' ? derive(clip, state.sources[clip.sourceId]?.aspect ?? 16 / 9) : null })),
    [group, state.sources],
  )
  const reports: ClipReport[] = useMemo(
    () => rows.flatMap(({ clip, derived }) => (derived?.report ? [{ clipId: clip.id, report: derived.report, offset: derived.offset }] : [])),
    [rows],
  )
  const merged = useMemo(() => mergeReports(reports), [reports])
  const score = useMemo(() => movementScore(reports), [reports])
  const reps = useMemo(() => pickReps(reports), [reports])
  const chain = useMemo(() => chainRead(reports), [reports])
  const ground = useMemo(() => groundRead(merged), [merged])
  const focus = merged ? sessionFocus(merged) : null
  const reading = rows.filter((r) => !r.derived).length

  if (!group) {
    return (
      <section className="session empty">
        <div className="session-empty">
          <Sparkles size={22} />
          <h2>Your session summary lands here</h2>
          <p>Add a clip or a whole session and analyze it. You'll see your movement score, what to work on, and your best rep, all in one place.</p>
          <button className="btn accent" onClick={() => dispatch({ type: 'set', patch: { screen: 'tools' } })}>
            Go to the tools <ArrowRight size={15} />
          </button>
        </div>
      </section>
    )
  }

  const rowOf = (id: string) => rows.find((r) => r.clip.id === id)
  const shots = reports.reduce((n, r) => n + r.report.shots.length, 0)
  const games = new Set(group.clips.map((c) => c.session?.game).filter((g) => g !== undefined)).size
  const facts = [
    group.kind === 'cloud' ? `${games} ${games === 1 ? 'game' : 'games'}` : null,
    group.kind === 'cloud' ? `${group.clips.length} ${group.clips.length === 1 ? 'rally' : 'rallies'}` : group.clips.length > 1 ? `${group.clips.length} clips` : null,
    `${shots} ${shots === 1 ? 'shot' : 'shots'} read`,
  ].filter(Boolean)
  const me = group.clips.some((c) => c.playerLook)
  const openTools = () => dispatch({ type: 'set', patch: { screen: 'tools' } })

  return (
    <section className="session" aria-label="Session summary">
      <div className="session-scroll">
        {groups.length > 1 && (
          <nav className="session-pick" aria-label="Choose a session">
            {groups.map((g) => (
              <button key={g.key} className={g === group ? 'chip on' : 'chip'} onClick={() => setPicked(g.key)}>
                {g.title}
              </button>
            ))}
          </nav>
        )}

        {/* The day at a glance. */}
        <header className="session-hero">
          <div className="hero-text">
            <span className="eyebrow">
              {group.kind === 'cloud' ? 'Full session' : 'Session'} · {formatDay(group.at)}
            </span>
            <h1>{score ? score.word : 'Reading your session'}</h1>
            <p className="hero-line">{score?.line ?? 'Your movement score appears once the clips are read.'}</p>
            <p className="hero-facts">
              {facts.join(' · ')}
              {reading > 0 && (
                <span className="hero-reading">
                  <LoaderCircle size={12} className="spin" /> Reading {reading} more
                </span>
              )}
            </p>
            {me ? (
              <p className="following me">
                <UserRound size={13} /> Following you, the player you picked.
              </p>
            ) : (
              <button
                className="following"
                onClick={() => {
                  // Open the clip in the tools with "Which one is you?" showing.
                  const clip = group.clips[0]
                  const pane = state.panes.slice(0, state.layout).findIndex((p) => p.clipId === clip.id)
                  if (pane < 0) dispatch({ type: 'assign', pane: state.active, clipId: clip.id })
                  const at = pane < 0 ? state.active : pane
                  dispatch({ type: 'set', patch: { screen: 'tools', active: at, picking: at, tool: 'none', markingCourt: false } })
                }}
              >
                <UserRound size={13} /> Following the player we tracked best. <b>Pick yourself</b> and this page follows you.
              </button>
            )}
          </div>
          {score && <ScoreRing score={score.score} groups={score.groups} />}
        </header>

        {/* The day's most beautiful moments, to share as a reel or a card. */}
        <HighlightsBlock rows={rows} score={score} at={group.at} />

        {/* What to work on. */}
        {focus && merged && (
          <section className="session-block">
            <h2 className="block-title">
              <Target size={15} /> {focus.fixes.length ? 'Take this into your next session' : 'Your focus'}
            </h2>
            {focus.fixes.length > 0 ? (
              <ol className={`fixes session-fixes n${focus.fixes.length}`}>
                {focus.fixes.map((f, k) => (
                  <FixCard key={f.metric.id} fix={f} report={merged} label={focus.polish ? 'To polish' : focus.fixes.length > 1 ? `Focus ${k + 1}` : 'Your focus'} />
                ))}
              </ol>
            ) : (
              <p className="block-note">{focus.headline}.</p>
            )}
            {focus.strength && (
              <p className="keep good">
                <span className="dot" aria-hidden />
                <span>
                  <b>Keep doing this:</b> {focus.strength.text}
                </span>
              </p>
            )}
          </section>
        )}

        {/* Best rep against the one to work on. */}
        {reps && (
          <section className="session-block">
            <h2 className="block-title">
              <Sparkles size={15} /> {repTitle(reps)}
            </h2>
            {reps.kind === 'soft' && <p className="block-note">No drives to time in this session, so here are your soft shots, judged by how calm and compact the body stayed.</p>}
            {reps.same && <p className="block-note">{reps.kind === 'soft' ? 'Your soft shots all looked about as calm as each other.' : 'Every drive we could time read the same way, so here they differ only in pace.'}</p>}
            <div className={reps.worst ? 'reps two' : 'reps'}>
              <RepCard rep={reps.best} row={rowOf(reps.best.clipId)} kind="best" soft={reps.kind === 'soft'} />
              {reps.worst && <RepCard rep={reps.worst} row={rowOf(reps.worst.clipId)} kind={reps.same ? 'other' : 'worst'} soft={reps.kind === 'soft'} />}
            </div>
          </section>
        )}

        {/* The ground-up wave across the day. */}
        {chain && (
          <section className="session-block">
            <h2 className="block-title">
              <Waves size={15} /> How the wave travelled
            </h2>
            <div className="chain">
              <div className="chain-count">
                <strong>{chain.waves}</strong>
                <span>
                  of {chain.timed} {chain.timed === 1 ? 'drive' : 'drives'}
                  <br />
                  built from the ground up
                </span>
              </div>
              <div className="chain-body">
                <p>{chain.line}</p>
                <ChainBar chain={chain} />
                <div className="chain-dots" aria-label="Every drive, in order">
                  {reports.flatMap(({ clipId, report, offset }) =>
                    report.sequences.map((s, k) => {
                      if (!s.power || s.verdict === 'unclear') return null
                      const v = verdictOf(s)
                      return (
                        <button key={`${clipId}-${k}`} className={`chain-dot ${v.tone}`} title={`${v.label}: watch it`} onClick={() => ws.openAt(clipId, offset + report.shots[k].t - 0.8)} />
                      )
                    }),
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

        {!chain && reports.some((r) => r.report.shots.length > 0) && (
          <section className="session-block">
            <h2 className="block-title">
              <Waves size={15} /> How the wave travelled
            </h2>
            <p className="block-note">Every shot this session was soft, where a short, quiet swing is right. The ground-up wave shows up once there are drives and serves to time.</p>
          </section>
        )}

        {/* How the body met the ground and loaded from it. */}
        {ground && <GroundBlock rows={ground} />}

        {/* Into the games and rallies. */}
        <Rallies group={group} rows={rows} />

        <footer className="session-foot">
          <button className="btn accent big" onClick={openTools}>
            Open the tools <ArrowRight size={16} />
          </button>
          <span>Measured in 3D from one camera. Treat the score as an estimate and watch the trend across sessions.</span>
        </footer>
      </div>
    </section>
  )
}

const GROUND_WORD = { good: 'In line', ok: 'Close', work: 'Work on' } as const

/** The feet and the whole-body bow, with how to film whatever this session couldn't show. */
function GroundBlock({ rows }: { rows: NonNullable<ReturnType<typeof groundRead>> }) {
  const read = rows.filter((r) => r.status)
  const unread = rows.filter((r) => !r.status)
  return (
    <section className="session-block ground-block">
      <h2 className="block-title">
        <Sprout size={15} /> From the feet up
      </h2>
      <p className="block-note">How your feet meet the court and how your whole body loads from them, heels to head. Each one comes with what to do next.</p>
      {read.length > 0 && (
        <ul className="ground-rows">
          {read.map((r) => (
            <li key={r.id} className={r.status!}>
              <div className="ground-head">
                <span className="dot" aria-hidden />
                <span className="ground-label">{r.label}</span>
                <span className="ground-value">{r.display}</span>
                <span className="ground-word">{GROUND_WORD[r.status!]}</span>
              </div>
              {r.advice && (
                <div className="ground-advice">
                  <p className="ground-do">
                    <b>{r.advice.title}.</b> {r.advice.cue}
                  </p>
                  {r.advice.drill && <DrillBox drill={r.advice.drill} />}
                </div>
              )}
              {r.keep && <p className="ground-keep">{r.keep}</p>}
            </li>
          ))}
        </ul>
      )}
      {unread.length > 0 && (
        <details className="ground-unread" open={read.length === 0}>
          <summary>
            {unread.length} more {unread.length === 1 ? 'read needs' : 'reads need'} different filming
          </summary>
          <ul>
            {unread.map((r) => (
              <li key={r.id}>
                <b>{r.label}.</b> {r.needs}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

/** The day's score in a gold ring, with each part of the body beneath it. */
function ScoreRing({ score, groups }: { score: number; groups: { group: keyof typeof GROUP_SHORT; score: number }[] }) {
  const r = 52
  const c = 2 * Math.PI * r
  return (
    <div className="score">
      <div className="score-ring">
        <svg viewBox="0 0 128 128" aria-hidden>
          <defs>
            <linearGradient id="score-gold" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#f9ebc4" />
              <stop offset="0.5" stopColor="#dab268" />
              <stop offset="1" stopColor="#ab7e3c" />
            </linearGradient>
          </defs>
          <circle className="score-track" cx="64" cy="64" r={r} />
          <circle className="score-arc" cx="64" cy="64" r={r} stroke="url(#score-gold)" strokeDasharray={`${(c * score) / 100} ${c}`} transform="rotate(-90 64 64)" />
        </svg>
        <div className="score-num">
          <strong>{score}</strong>
          <span>Movement score</span>
        </div>
      </div>
      <ul className="score-parts">
        {groups.map((g) => (
          <li key={g.group}>
            <span>{GROUP_SHORT[g.group]}</span>
            <span className="part-bar" style={{ '--v': `${g.score}%` } as CSSProperties} />
            <b>{g.score}</b>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ChainBar({ chain }: { chain: NonNullable<ReturnType<typeof chainRead>> }) {
  const parts: [string, number, string][] = [
    ['good', chain.waves, 'Ground-up wave'],
    ['ok', chain.together, 'All at once'],
    ['work', chain.broken + chain.armOnly, 'Broke or arm only'],
  ]
  return (
    <div className="chain-bar">
      <div className="chain-track">
        {parts.map(([tone, n]) => (n ? <span key={tone} className={tone} style={{ flex: n }} /> : null))}
      </div>
      <div className="chain-legend">
        {parts.map(([tone, n, label]) => (
          <span key={tone} className={tone}>
            <i /> {label} <b>{n}</b>
          </span>
        ))}
      </div>
    </div>
  )
}

function repTitle(reps: RepPair): string {
  const what = reps.kind === 'soft' ? 'soft shot' : 'rep'
  if (!reps.worst) return `Your best ${what}`
  if (reps.same) return reps.kind === 'soft' ? 'Two of your soft shots' : 'Your fastest and slowest drives'
  return `Your best ${what}, and one to work on`
}

const SOFT_LINE = {
  best: 'Calm and compact: the body stayed quiet and the paddle did the touch. This is the feel to repeat.',
  worst: 'More body turn than a soft shot needs. Keep the chest quiet, keep the swing short and lift with your legs.',
  other: 'A calm, compact soft shot.',
}

function RepCard({ rep, row, kind, soft }: { rep: Rep; row: Row | undefined; kind: 'best' | 'worst' | 'other'; soft: boolean }) {
  const ws = useWorkspace()
  const source = row ? ws.sourceOf(row.clip) : null
  const d = row?.derived
  if (!row || !d || !source) return null
  return (
    <article className={`rep ${kind}`}>
      <div className="rep-head">
        <span className="rep-label">{kind === 'best' ? 'Best rep' : kind === 'worst' ? 'Work on this one' : soft ? 'Another soft shot' : 'Another drive'}</span>
        <VerdictChip seq={rep.seq} />
      </div>
      <div className="rep-main">
        <RepPreview url={source.url} t={rep.t} frames={d.frames} offset={d.offset} aspect={source.aspect} hand={d.report?.hand ?? 'right'} label={`${kind === 'best' ? 'Best' : 'Other'} rep, slowed down`} />
        <div className="rep-side">
          <SequenceGraph seq={rep.seq} compact />
          <p className="rep-line">{soft ? SOFT_LINE[kind] : rep.seq.line}</p>
          <button className="btn small ghost rep-open" onClick={() => ws.openAt(row.clip.id, rep.t - 0.8)}>
            <Play size={13} /> Watch in the tools
          </button>
          <span className="rep-where">
            {row.clip.name} · {formatTime(rep.t - row.clip.start, false)}
          </span>
        </div>
      </div>
    </article>
  )
}

/** Games and rallies (for a full session) or each clip's rallies, as tiles that open the tools at that moment. */
function Rallies({ group, rows }: { group: SessionGroup; rows: Row[] }) {
  const ws = useWorkspace()
  type Tile = { key: string; clip: Clip; title: string; sub: string; t: number; tones: string[] }
  const sections: { title: string; tiles: Tile[] }[] = []
  const tonesOf = (row: Row | undefined, from = -Infinity, to = Infinity) => {
    const r = row?.derived?.report
    if (!r) return []
    return r.sequences
      .map((s, k) => ({ s, t: (row!.derived!.offset ?? 0) + r.shots[k].t }))
      .filter(({ s, t }) => s.power && s.verdict !== 'unclear' && t >= from && t <= to)
      .map(({ s }) => verdictOf(s).tone)
  }
  if (group.kind === 'cloud') {
    for (const row of rows) {
      const c = row.clip
      const title = `Game ${c.session!.game}`
      let sec = sections.find((s) => s.title === title)
      if (!sec) sections.push((sec = { title, tiles: [] }))
      sec.tiles.push({
        key: c.id,
        clip: c,
        title: `Rally ${c.session!.rally}`,
        sub: `${c.session!.shots} ${c.session!.shots === 1 ? 'shot' : 'shots'} · ${formatTime(clipLength(c), false)}`,
        t: c.start,
        tones: tonesOf(row),
      })
    }
  } else {
    for (const row of rows) {
      const h = row.derived?.highlights
      const tiles: Tile[] = (h?.rallies ?? []).map((r, k) => ({
        key: `${row.clip.id}-${k}`,
        clip: row.clip,
        title: `Rally ${k + 1}`,
        sub: `${r.hits.length} ${r.hits.length === 1 ? 'shot' : 'shots'} · ${formatTime(r.end - r.start, false)}`,
        t: r.start,
        tones: tonesOf(row, r.start, r.end),
      }))
      if (!tiles.length) {
        tiles.push({ key: row.clip.id, clip: row.clip, title: 'Whole clip', sub: formatTime(clipLength(row.clip), false), t: row.clip.start, tones: tonesOf(row) })
      }
      sections.push({ title: row.clip.name, tiles })
    }
  }
  if (!sections.length) return null
  return (
    <section className="session-block">
      <h2 className="block-title">
        <Footprints size={15} /> {group.kind === 'cloud' ? 'Games and rallies' : 'Rallies'}
      </h2>
      {sections.map((sec) => (
        <div key={sec.title} className="rally-sec">
          <h3>{sec.title}</h3>
          <div className="rally-tiles">
            {sec.tiles.map((t) => (
              <button key={t.key} className="rally-tile" onClick={() => ws.openAt(t.clip.id, t.t)}>
                <span className="rally-thumb">
                  {t.clip.thumb ? <img src={t.clip.thumb} alt="" draggable={false} /> : null}
                  <Play size={14} className="rally-play" />
                </span>
                <span className="rally-text">
                  <strong>{t.title}</strong>
                  <small>{t.sub}</small>
                  {t.tones.length > 0 && (
                    <span className="rally-dots" aria-label="Drives in this rally">
                      {t.tones.slice(0, 12).map((tone, k) => (
                        <i key={k} className={tone} />
                      ))}
                    </span>
                  )}
                </span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </section>
  )
}
