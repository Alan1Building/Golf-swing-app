import { Bell, BellRing, CloudUpload, LoaderCircle, Scissors, X } from 'lucide-react'
import { useState } from 'react'
import type { CloudRecord } from './cloud'
import { useCloud } from './cloudContext'
import { formatTime } from './format'

const gb = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`)

const STAGE: Record<string, string> = {
  reading: 'Reading the video',
  scanning: 'Finding the play',
  planning: 'Finding the play',
  tracking: 'Tracking every body in 3D',
  splitting: 'Cutting games, rallies and shots',
  done: 'Cutting games, rallies and shots',
}

/** Full sessions being offered, uploaded or split in the cloud, at the top of the library. */
export default function CloudCards() {
  const { enabled, records } = useCloud()
  if (!enabled) return null
  const shown = records.filter((r) => r.state !== 'dismissed' && r.state !== 'imported')
  if (!shown.length) return null
  return (
    <div className="cloud-cards">
      {shown.map((r) => (
        <CloudCard key={r.sourceId} r={r} />
      ))}
    </div>
  )
}

function CloudCard({ r }: { r: CloudRecord }) {
  const { start, dismiss, notify, canNotify } = useCloud()
  const [asking, setAsking] = useState(false)
  const busy = r.state === 'uploading' || r.state === 'queued' || r.state === 'processing' || r.state === 'done'
  const pct = Math.round(r.progress * 100)

  let title = r.name
  let line = ''
  if (r.state === 'offered') line = 'This looks like a full session. Send it to the cloud and get back every game, rally and shot, with the dead time cut.'
  else if (r.state === 'uploading') line = `Uploading ${pct}%${r.size ? ` of ${gb(r.size)}` : ''}. You can keep using the app.`
  else if (r.state === 'paused') line = r.message ?? 'Upload paused.'
  else if (r.state === 'queued') line = 'Uploaded. Waiting for a machine.'
  else if (r.state === 'processing') line = `${STAGE[r.stage ?? ''] ?? 'Working'} · ${pct}%`
  else if (r.state === 'done') line = r.message ?? 'Ready. Bringing the rallies in.'
  else if (r.state === 'error') line = r.message ?? 'Something went wrong.'
  if (r.state === 'offered') title = `Split “${r.name}”?`

  return (
    <div className={`cloud-card ${r.state}`}>
      <div className="cloud-head">
        <span className="cloud-icon">{busy ? <LoaderCircle size={14} className="spin" /> : r.state === 'offered' ? <Scissors size={14} /> : <CloudUpload size={14} />}</span>
        <strong>{title}</strong>
        <button className="cloud-x" onClick={() => dismiss(r.sourceId)} aria-label="Hide" title={r.state === 'uploading' ? 'Stop the upload' : 'Hide'}>
          <X size={13} />
        </button>
      </div>
      <p>{line}</p>
      {(r.state === 'uploading' || r.state === 'processing' || r.state === 'paused') && (
        <div className="progress-line">
          <span style={{ width: `${pct}%` }} />
        </div>
      )}
      {r.summary && r.state === 'done' && (
        <p className="cloud-sum">
          {r.summary.games} games · {r.summary.rallies} rallies · {r.summary.shots} shots · {formatTime(r.summary.live, false)} of play
        </p>
      )}
      <div className="cloud-actions">
        {r.state === 'offered' && (
          <>
            <button className="btn accent small" onClick={() => start(r.sourceId)}>
              <CloudUpload size={13} /> Upload and split
            </button>
            <button className="btn ghost small" onClick={() => dismiss(r.sourceId)}>
              Keep on this device
            </button>
          </>
        )}
        {(r.state === 'error' || r.state === 'paused') && !r.id && (
          <button className="btn small" onClick={() => start(r.sourceId)}>
            Try again
          </button>
        )}
        {r.id && (r.state === 'uploading' || r.state === 'queued' || r.state === 'processing') && canNotify && (
          <button
            className="btn ghost small"
            disabled={r.wantsNotice || asking}
            onClick={async () => {
              setAsking(true)
              await notify(r.sourceId)
              setAsking(false)
            }}
          >
            {r.wantsNotice ? <BellRing size={13} /> : <Bell size={13} />} {r.wantsNotice ? "We'll let you know" : 'Notify me when ready'}
          </button>
        )}
      </div>
    </div>
  )
}
