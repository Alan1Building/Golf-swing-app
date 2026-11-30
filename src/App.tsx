import { useEffect, useRef, useState } from 'react'
import ClipViewer from './components/ClipViewer'
import { loadPoseLandmarker } from './lib/pose'

type Clip = { url: string; name: string }

export default function App() {
  const [clip, setClip] = useState<Clip | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => () => {
    if (clip) URL.revokeObjectURL(clip.url)
  }, [clip])

  function openFile(file: File | undefined) {
    if (!file) return
    if (!file.type.startsWith('video/') && !/\.(mov|mp4|m4v|webm)$/i.test(file.name)) return
    setClip({ url: URL.createObjectURL(file), name: file.name })
    // Start fetching the body-tracking model in the background.
    void loadPoseLandmarker().catch(() => {})
  }

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <img className="logo" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={32} height={32} />
          <span className="brand-text">
            <span>Pickleball</span>
            <small>by Paideia Kinesis</small>
          </span>
        </div>
        {clip && (
          <button className="ghost" onClick={() => inputRef.current?.click()}>
            New video
          </button>
        )}
      </header>

      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        hidden
        onChange={(e) => {
          openFile(e.target.files?.[0])
          e.target.value = ''
        }}
      />

      <main>
        {clip ? (
          <ClipViewer key={clip.url} src={clip.url} fileName={clip.name} />
        ) : (
          <section className="welcome">
            <h1>Play pickleball with your whole body</h1>
            <p className="lead">
              Film yourself playing and get feedback on how your whole body moves: whether power flows from the
              ground up, how smoothly you move between shots, your posture, base and balance, and where you stand on
              the court. Everything runs on your device.
            </p>
            <div
              className={dragOver ? 'drop over' : 'drop'}
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault()
                setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragOver(false)
                openFile(e.dataTransfer.files?.[0])
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click()
              }}
            >
              <strong>Film or choose a video of you playing</strong>
              <span>On a phone you can record right now. On a computer, drop a video here.</span>
            </div>
            <div className="tips">
              <h2>Filming tips</h2>
              <ul>
                <li>Keep the phone still: a tripod or a fence clip behind the baseline works well.</li>
                <li>From behind (or in front) shows your base, knees, balance and court position.</li>
                <li>From the side, level with you, shows posture, knee bend and hip extension.</li>
                <li>Keep your whole body in frame, head to feet, for the whole clip. Good light helps.</li>
                <li>Clips up to 30 seconds are analyzed. A drill or a few rallies is ideal.</li>
              </ul>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}
