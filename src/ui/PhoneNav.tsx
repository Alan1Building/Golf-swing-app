import { Clapperboard, Play, SlidersHorizontal, Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import { useWorkspace } from './context'
import type { PhoneTab } from './phone'

const LEFT: [PhoneTab, ReactNode, string][] = [
  ['session', <Sparkles key="s" size={20} />, 'Session'],
  ['watch', <Play key="w" size={20} />, 'Watch'],
]
const RIGHT: [PhoneTab, ReactNode, string][] = [
  ['tools', <SlidersHorizontal key="t" size={20} />, 'Tools'],
  ['clips', <Clapperboard key="c" size={20} />, 'Clips'],
]

/**
 * The phone's tab bar: the session summary, the video, the tools and the clip
 * library, with the record button raised in the middle in gold leaf.
 */
export default function PhoneNav({ tab, onTab, onRecord }: { tab: PhoneTab; onTab: (t: PhoneTab) => void; onRecord: () => void }) {
  const { state } = useWorkspace()
  const busy = state.clips.some((c) => c.analysis.status === 'running' || c.analysis.status === 'queued')
  const item = ([t, icon, label]: [PhoneTab, ReactNode, string]) => (
    <button key={t} className={tab === t ? 'on' : ''} onClick={() => onTab(t)} aria-current={tab === t ? 'page' : undefined}>
      {icon}
      <span>{label}</span>
      {t === 'clips' && state.clips.length > 0 && <em className="pn-count">{state.clips.length}</em>}
      {t === 'tools' && busy && <em className="pn-dot" aria-label="Analyzing" />}
    </button>
  )
  return (
    <nav className="phone-nav" aria-label="Screens">
      {LEFT.map(item)}
      <button className="pn-record" onClick={onRecord} aria-label="Record a session">
        <span className="pn-record-ring">
          <span className="pn-record-dot" />
        </span>
        <span>Record</span>
      </button>
      {RIGHT.map(item)}
    </nav>
  )
}
