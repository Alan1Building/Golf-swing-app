import { LoaderCircle, ShieldCheck, Sparkles, Trash2, Upload } from 'lucide-react'
import { useState, type CSSProperties } from 'react'
import { useWorkspace } from './context'
import { formatDay, formatTime } from './format'
import { PANE_COLORS, PANE_LETTERS, clipLength, type Clip } from './model'
import PanelArt from './PanelArt'
import { CLIP_MIME } from './VideoPane'

type Filter = 'all' | 'analyzed'

/** The right panel: every clip you've added, newest first, kept on this device. */
export default function LibraryPanel() {
  const { state, dispatch, pickFiles, removeClip, persistent } = useWorkspace()
  const [filter, setFilter] = useState<Filter>('all')
  const [dropping, setDropping] = useState(false)
  const { addFiles } = useWorkspace()

  const clips = state.clips.filter((c) => filter === 'all' || c.analysis.status === 'done' || c.analysis.status === 'stored')
  const groups: [string, Clip[]][] = []
  for (const c of [...clips].sort((a, b) => b.createdAt - a.createdAt)) {
    const day = formatDay(c.createdAt)
    const g = groups.find(([d]) => d === day)
    if (g) g[1].push(c)
    else groups.push([day, [c]])
  }
  const panesOf = (id: string) => state.panes.map((p, i) => (p.clipId === id && i < state.layout ? i : -1)).filter((i) => i >= 0)

  return (
    <aside
      className={dropping ? 'library dropping' : 'library'}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDropping(true)
        }
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDropping(false)
        addFiles(e.dataTransfer.files)
      }}
    >
      <PanelArt />
      <div className="lib-head">
        <div className="tabs">
          <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>
            Clips <small>{state.clips.length}</small>
          </button>
          <button className={filter === 'analyzed' ? 'on' : ''} onClick={() => setFilter('analyzed')}>
            Analyzed
          </button>
        </div>
      </div>

      <div className="lib-body">
        <div className="lib-grid">
          <button className="tile upload" onClick={pickFiles}>
            <span className="upload-icon">
              <Upload size={16} />
            </span>
            <strong>Add videos</strong>
            <small>MP4, MOV or WebM · Stays on your device</small>
          </button>
        </div>

        {groups.map(([day, list]) => (
          <div key={day} className="lib-group">
            <h4>{day}</h4>
            <div className="lib-grid">
              {list.map((c) => {
                const on = panesOf(c.id)
                const busy = c.analysis.status === 'queued' || c.analysis.status === 'running'
                const done = c.analysis.status === 'done' || c.analysis.status === 'stored'
                return (
                  <div
                    key={c.id}
                    className={on.length ? 'tile clip in-pane' : 'tile clip'}
                    style={on.length ? ({ '--tag': PANE_COLORS[on[0]] } as CSSProperties) : undefined}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(CLIP_MIME, c.id)
                      e.dataTransfer.effectAllowed = 'copy'
                    }}
                    onClick={() => dispatch({ type: 'assign', pane: state.active, clipId: c.id })}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') dispatch({ type: 'assign', pane: state.active, clipId: c.id })
                    }}
                    title={`Open in pane ${PANE_LETTERS[state.active]}`}
                  >
                    {c.thumb ? <img src={c.thumb} alt="" draggable={false} /> : <div className="thumb-ph" />}
                    <div className="tile-badges">
                      {on.map((i) => (
                        <span key={i} className="mini-tag" style={{ '--tag': PANE_COLORS[i] } as CSSProperties}>
                          {PANE_LETTERS[i]}
                        </span>
                      ))}
                    </div>
                    <button
                      className="tile-del"
                      onClick={(e) => {
                        e.stopPropagation()
                        removeClip(c.id)
                      }}
                      aria-label={`Delete ${c.name}`}
                      title="Delete from this device"
                    >
                      <Trash2 size={13} />
                    </button>
                    <div className="tile-foot">
                      <span className="tile-name">{c.name}</span>
                      <span className="tile-meta">
                        {busy ? <LoaderCircle size={11} className="spin" /> : done ? <Sparkles size={11} className="gold" /> : null}
                        {formatTime(clipLength(c), false)}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        ))}

        {!state.clips.length && <p className="lib-empty">Your clips will collect here, so you can compare yourself with earlier sessions.</p>}
      </div>

      <div className="lib-foot">
        <ShieldCheck size={14} />
        {persistent ? 'Saved on this device only. Never uploaded.' : 'Clips stay on your device and are never uploaded.'}
      </div>
    </aside>
  )
}
