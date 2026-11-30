import { Check, Undo2, UserRound } from 'lucide-react'
import { useEffect, useState, type CSSProperties } from 'react'
import { frameAt } from '../lib/pose'
import type { Derived } from './analysis'
import { useVideoClock, useWorkspace } from './context'
import type { Clip } from './model'
import { isMe, playerBox, shirtColor, type Box } from './pickMe'

type Thanks = { box: Box; undo: () => void; clips: number; at: number }

const boxStyle = (b: Box): CSSProperties => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` })

/**
 * "Which one is you?" over a video: every player in the frame gets a soft
 * ring to tap. Tapping one remembers them as you, in every clip and rally,
 * then says so with a short glow and an undo.
 */
export default function PlayerPicker({ pane, clip, derived, asking, auto }: { pane: number; clip: Clip; derived: Derived; asking: boolean; auto: boolean }) {
  const { state, dispatch, videos } = useWorkspace()
  const video = videos[pane]
  const { t } = useVideoClock(video)
  const [thanks, setThanks] = useState<Thanks | null>(null)

  useEffect(() => {
    if (!thanks) return
    const id = setTimeout(() => setThanks(null), 6500)
    return () => clearTimeout(id)
  }, [thanks])

  const local = t - derived.offset
  const people = derived.tracks.map((tr, i) => {
    const lm = frameAt(tr.frames, local)?.landmarks
    return { i, box: lm ? playerBox(lm) : null, color: shirtColor(tr.look), look: tr.look }
  })
  const inView = people.filter((p) => p.box)
  const youHere = isMe(derived.tracks, derived.chosen, state.me)
  const guess = !state.me ? derived.chosen : -1

  function pick(i: number, box: Box) {
    const look = derived.tracks[i].look
    video?.pause()
    // Remember how things were, for undo.
    const before = { me: state.me, players: Object.fromEntries(state.clips.map((c) => [c.id, { player: c.player, playerLook: c.playerLook, pickSkipped: c.pickSkipped }])) }
    if (look) dispatch({ type: 'setMe', me: { look, at: Date.now() }, clipId: clip.id, player: i })
    else {
      // An older analysis without clothing colours: this clip only.
      dispatch({ type: 'patchClip', id: clip.id, patch: { player: i, pickSkipped: undefined } })
      dispatch({ type: 'set', patch: { picking: null } })
    }
    setThanks({
      box,
      clips: look ? state.clips.length : 1,
      at: Date.now(),
      undo: () => {
        dispatch({ type: 'restorePlayers', me: before.me, players: before.players })
        setThanks(null)
      },
    })
  }

  function notNow() {
    if (state.picking === pane) dispatch({ type: 'set', patch: { picking: null } })
    if (auto) dispatch({ type: 'patchClip', id: clip.id, patch: { pickSkipped: true } })
  }

  return (
    <>
      {asking && (
        <div className="picker" role="dialog" aria-label="Which one is you?">
          <div className="picker-veil" />
          {people.map(
            (p) =>
              p.box && (
                <button
                  key={derived.tracks[p.i].id}
                  className={['picker-ring', p.box.y + p.box.h > 0.9 && 'inside', p.i === guess && 'guess', p.i === derived.chosen && youHere && 'you'].filter(Boolean).join(' ')}
                  style={{ ...boxStyle(p.box), '--shirt': p.color ?? 'var(--peri-2)' } as CSSProperties}
                  onClick={(e) => {
                    e.stopPropagation()
                    pick(p.i, p.box!)
                  }}
                  aria-label={`This is me: player ${p.i + 1}`}
                >
                  <span className="picker-tag">
                    <i className="picker-swatch" />
                    <span className="picker-name">{p.i === derived.chosen && youHere ? 'You' : p.i === guess ? 'You?' : `Player ${p.i + 1}`}</span>
                    <span className="picker-cta">This is me</span>
                  </span>
                </button>
              ),
          )}
          <div className="picker-card" onPointerUp={(e) => e.stopPropagation()}>
            <span className="picker-icon">
              <UserRound size={16} />
            </span>
            <div>
              <em className="picker-short">Tap yourself</em>
              <strong>{state.me && auto ? "We couldn't spot you here" : 'Which one is you?'}</strong>
              <span>
                {inView.length
                  ? 'Tap yourself once. Every rally, shot and report will follow you, not your partner or opponents.'
                  : "Nobody is in view right now. Scrub to a moment where you're on screen."}
              </span>
            </div>
            <button className="btn ghost small" onClick={notNow}>
              Not now
            </button>
          </div>
        </div>
      )}
      {thanks && (
        <div className="picker-thanks" key={thanks.at}>
          <span className="picker-burst" style={boxStyle(thanks.box)} />
          <div className="picker-toast" role="status" onPointerUp={(e) => e.stopPropagation()}>
            <Check size={15} />
            <span>
              Got it, that's you.{' '}
              <em className="picker-more">{thanks.clips > 2 ? `Following you in all ${thanks.clips} clips.` : thanks.clips === 2 ? 'Following you in both clips.' : 'Following you from here on.'}</em>
            </span>
            <button className="btn ghost small" onClick={thanks.undo}>
              <Undo2 size={13} /> Undo
            </button>
          </div>
        </div>
      )}
    </>
  )
}
