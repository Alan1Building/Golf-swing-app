import { Circle, DraftingCompass, MousePointer2, Slash, Trash2, Undo2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { COLORS, type Tool } from '../lib/drawing'
import { useWorkspace } from './context'

const TOOLS: [Tool, ReactNode, string][] = [
  ['none', <MousePointer2 key="none" size={17} />, 'Select and play (Esc)'],
  ['line', <Slash key="line" size={17} />, 'Line: drag along the spine or a shin'],
  ['angle', <DraftingCompass key="angle" size={17} />, 'Angle: tap three points, the middle one is the corner'],
  ['circle', <Circle key="circle" size={17} />, 'Circle: drag from the center out'],
]

/** The floating drawing toolbar on the right edge of the stage. */
export default function ToolPill() {
  const { state, dispatch, activeClip } = useWorkspace()
  const shapes = activeClip?.shapes ?? []
  const nextColor = COLORS[(COLORS.indexOf(state.color) + 1) % COLORS.length]

  return (
    <div className="tool-pill" role="toolbar" aria-label="Drawing tools" aria-orientation="vertical">
      {TOOLS.map(([t, icon, label]) => (
        <button
          key={t}
          className={state.tool === t ? 'on' : ''}
          onClick={() => dispatch({ type: 'set', patch: { tool: t, markingCourt: false } })}
          aria-label={label}
          title={label}
          aria-pressed={state.tool === t}
        >
          {icon}
        </button>
      ))}
      <span className="tool-sep" />
      <button
        onClick={() => dispatch({ type: 'set', patch: { color: nextColor } })}
        aria-label="Change drawing color"
        title="Drawing color"
      >
        <span className="color-dot" style={{ background: state.color }} />
      </button>
      <button
        onClick={() => activeClip && dispatch({ type: 'patchClip', id: activeClip.id, patch: { shapes: shapes.slice(0, -1) } })}
        disabled={!shapes.length}
        aria-label="Undo last drawing"
        title="Undo last drawing"
      >
        <Undo2 size={17} />
      </button>
      <button
        onClick={() => activeClip && dispatch({ type: 'patchClip', id: activeClip.id, patch: { shapes: [] } })}
        disabled={!shapes.length}
        aria-label="Clear drawings"
        title="Clear drawings"
      >
        <Trash2 size={17} />
      </button>
    </div>
  )
}
