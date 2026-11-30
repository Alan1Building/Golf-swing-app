import { useEffect, useRef, useState } from 'react'
import SwingViewer from './components/SwingViewer'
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
          <span className="logo" aria-hidden>⛳</span>
          <span>Golf Swing App</span>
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
          <SwingViewer key={clip.url} src={clip.url} fileName={clip.name} />
        ) : (
          <section className="welcome">
            <h1>See your swing frame by frame</h1>
            <p className="lead">
              Film or upload a swing, slow it down, draw lines and angles, and let body tracking map your
              movement. Everything runs on your device.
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
              <strong>Film or choose a swing video</strong>
              <span>On a phone you can record right now. On a computer, drop a video here.</span>
            </div>
            <div className="tips">
              <h2>Filming tips</h2>
              <ul>
                <li>Prop the phone at hip height, about 3 to 4 meters (10 to 12 feet) away.</li>
                <li>Face-on (facing your chest) or down-the-line (behind your hands, looking at the target).</li>
                <li>Keep your whole body and the club in frame, start to finish.</li>
                <li>Use slow-motion mode if your phone has it, in good light.</li>
              </ul>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}
