import { Share, SquarePlus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isIOS, isStandalone } from './phone'
import { canPrompt, onInstallChange, promptInstall } from './pwa'

const KEY = 'pk-install-hidden'

const hidden = () => {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

/** Offers to put the app on the home screen, once, until it's installed or waved away. */
export default function InstallCard() {
  const [, bump] = useState(0)
  const [gone, setGone] = useState(() => hidden() || isStandalone())
  useEffect(() => onInstallChange(() => bump((n) => n + 1)), [])
  const ios = isIOS()
  if (gone || (!ios && !canPrompt())) return null
  const hide = () => {
    try {
      localStorage.setItem(KEY, '1')
    } catch {
      /* private browsing */
    }
    setGone(true)
  }
  return (
    <div className="install-card">
      <span className="install-icon">
        <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" width="40" height="40" />
      </span>
      <div className="install-text">
        <strong>Keep it on your home screen</strong>
        {ios ? (
          <p>
            Tap <Share size={13} aria-label="Share" /> in Safari, then <b>Add to Home Screen</b>. It opens full screen, like an app.
          </p>
        ) : (
          <p>Opens full screen, straight to the camera, like an app.</p>
        )}
      </div>
      {!ios && (
        <button className="btn accent small" onClick={() => void promptInstall().then((ok) => ok && setGone(true))}>
          <SquarePlus size={14} /> Install
        </button>
      )}
      <button className="install-x" onClick={hide} aria-label="Hide">
        <X size={14} />
      </button>
    </div>
  )
}
