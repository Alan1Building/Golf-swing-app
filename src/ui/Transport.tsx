import { ChevronLeft, ChevronRight, Link2, Pause, Play, Repeat, SkipBack, SkipForward, Unlink2, Zap } from 'lucide-react'
import { useDerived } from './analysis'
import { useVideoClock, useWorkspace } from './context'
import type { SetPatch } from './model'

const SPEEDS: [number, string][] = [
  [1, '1×'],
  [0.5, '½×'],
  [0.25, '¼×'],
  [0.125, '⅛×'],
]

/** The floating playback pill at the bottom of the stage. */
export default function Transport() {
  const { state, dispatch, videos, toggle, step, jumpShot, activeClip, sourceOf } = useWorkspace()
  const derived = useDerived(activeClip, sourceOf(activeClip))
  const hasShots = !!derived?.highlights?.hits.length
  const { paused } = useVideoClock(videos[state.active])
  const visibleWithClips = state.panes.slice(0, state.layout).filter((p) => p.clipId).length
  const set = (patch: SetPatch) => dispatch({ type: 'set', patch })

  return (
    <div className="transport" role="toolbar" aria-label="Playback">
      {state.layout > 1 && (
        <button
          className={state.linked ? 'tp-btn on' : 'tp-btn'}
          onClick={() => set({ linked: !state.linked })}
          title={state.linked ? 'Panes play together. Click to control each pane on its own.' : 'Panes play separately. Click to link them.'}
          disabled={visibleWithClips < 2}
        >
          {state.linked ? <Link2 size={16} /> : <Unlink2 size={16} />}
          <span>{state.linked ? 'Synced' : 'Free'}</span>
        </button>
      )}
      <span className="tp-sep" />
      <button className="tp-icon" onClick={() => jumpShot(state.active, -1)} disabled={!hasShots} aria-label="Previous shot" title="Previous shot (P)">
        <SkipBack size={16} />
      </button>
      <button className="tp-icon" onClick={() => step(state.active, -1)} aria-label="Back one frame" title="Back one frame (←)">
        <ChevronLeft size={18} />
      </button>
      <button className="tp-play" onClick={() => toggle(state.active)} aria-label={paused ? 'Play' : 'Pause'} title="Play or pause (space)">
        {paused ? <Play size={18} fill="currentColor" /> : <Pause size={18} fill="currentColor" />}
      </button>
      <button className="tp-icon" onClick={() => step(state.active, 1)} aria-label="Forward one frame" title="Forward one frame (→)">
        <ChevronRight size={18} />
      </button>
      <button className="tp-icon" onClick={() => jumpShot(state.active, 1)} disabled={!hasShots} aria-label="Next shot" title="Next shot (N)">
        <SkipForward size={16} />
      </button>
      <span className="tp-sep" />
      <div className="seg small" role="radiogroup" aria-label="Speed">
        {SPEEDS.map(([s, label]) => (
          <button key={s} className={s === state.speed ? 'on' : ''} onClick={() => set({ speed: s })} role="radio" aria-checked={s === state.speed}>
            {label}
          </button>
        ))}
      </div>
      <button
        className={state.skipDead ? 'tp-btn on' : 'tp-btn'}
        onClick={() => set({ skipDead: !state.skipDead })}
        disabled={!hasShots}
        aria-pressed={state.skipDead}
        title={state.skipDead ? 'Playing rallies only. Click to play everything.' : 'Play rallies only, skipping the time between them'}
      >
        <Zap size={15} />
        <span>Rallies</span>
      </button>
      <button className={state.loop ? 'tp-icon on' : 'tp-icon'} onClick={() => set({ loop: !state.loop })} aria-label="Loop" title="Loop the trimmed clip">
        <Repeat size={16} />
      </button>
    </div>
  )
}
