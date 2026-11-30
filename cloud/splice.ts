/**
 * The cloud worker's decision steps, run with Node (built to cloud/dist/splice.mjs
 * by `npm run build:cloud`). The Python side does the video work (decoding,
 * pose); this side decides where the play is, using the app's own code.
 *
 *   node splice.mjs plan   <work dir>   quick look + sound -> plan.json (windows, pieces, pops)
 *   node splice.mjs finish <work dir>   close-look pieces -> session.json + rallies/<n>.json
 *
 * The work dir holds source.json ({ name, duration, aspect, hasAudio }),
 * audio.f32 (mono 16 kHz floats, when there's sound), scan.json (quick-look
 * frames, packed) and pieces/<i>.json (close-look frames, packed).
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { findPops } from '../src/lib/highlights'
import {
  assembleSession,
  findLiveWindows,
  rallyFrames,
  ralliesInWindow,
  splitIntoPieces,
  unpackFrames,
  type LiveScan,
  type PackedFrame,
  type SessionSummary,
} from '../src/lib/session'
import type { TimeRange } from '../src/lib/pose'

const AUDIO_RATE = 16000

type Source = SessionSummary['source']
type Plan = { pops: number[] | null; scan: LiveScan; pieces: { window: number; start: number; end: number }[] }

const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T
const writeJson = (p: string, v: unknown) => writeFileSync(p, JSON.stringify(v))

function plan(dir: string) {
  const source = readJson<Source>(join(dir, 'source.json'))
  let pops: number[] | null = null
  const audioPath = join(dir, 'audio.f32')
  if (source.hasAudio && existsSync(audioPath)) {
    const buf = readFileSync(audioPath)
    const samples = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4))
    pops = findPops(samples, AUDIO_RATE).map((t) => Math.round(t * 1000) / 1000)
  }
  const frames = unpackFrames(readJson<PackedFrame[]>(join(dir, 'scan.json')))
  const scan = findLiveWindows(frames, source.aspect, source.duration, pops)
  const pieces = splitIntoPieces(scan.windows)
  writeJson(join(dir, 'plan.json'), { pops, scan, pieces } satisfies Plan)
  const live = scan.windows.reduce((s, w) => s + w.end - w.start, 0)
  console.log(
    `plan: ${scan.windows.length} windows, ${Math.round(live)} of ${Math.round(source.duration)} s kept for the close look` +
      `${scan.keptAll ? ' (kept everything)' : ''}, ${pops ? pops.length : 'no'} pops, ${pieces.length} pieces`,
  )
}

function finish(dir: string) {
  const source = readJson<Source>(join(dir, 'source.json'))
  const { pops, scan, pieces } = readJson<Plan>(join(dir, 'plan.json'))
  // Join each window's pieces back together, in order.
  const byWindow: PackedFrame[][] = scan.windows.map(() => [])
  pieces.forEach((p, i) => {
    const file = join(dir, 'pieces', `${i}.json`)
    if (existsSync(file)) byWindow[p.window].push(...readJson<PackedFrame[]>(file))
  })
  const perWindow = scan.windows.map((w: TimeRange, i) => ralliesInWindow(unpackFrames(byWindow[i]), w, source.aspect, pops))
  const session = assembleSession(source, perWindow, pops, scan)
  mkdirSync(join(dir, 'out', 'rallies'), { recursive: true })
  const all = byWindow.flat().sort((a, b) => a.t - b.t)
  for (const r of session.rallies) {
    const { range, raw } = rallyFrames(all, r)
    writeJson(join(dir, 'out', 'rallies', `${r.n}.json`), { range, raw })
  }
  writeJson(join(dir, 'out', 'session.json'), session)
  const st = session.stats
  console.log(
    `finish: ${session.games.length} games, ${session.rallies.length} rallies, ${st.shots} shots; ` +
      `${Math.round(st.live)} s of play, ${Math.round(st.dead)} s of dead time skipped`,
  )
}

const [cmd, dir] = process.argv.slice(2)
if (cmd === 'plan') plan(dir)
else if (cmd === 'finish') finish(dir)
else {
  console.error('usage: node splice.mjs plan|finish <work dir>')
  process.exit(2)
}
