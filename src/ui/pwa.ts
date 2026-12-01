/**
 * Installing the app to the home screen. The service worker (public/sw.js) lets
 * the app open when the signal drops and carries "your session is ready" notices.
 * Chrome and Android offer an install prompt, which is held here until the person
 * taps Install; iPhones install from Safari's Share menu instead.
 */
type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let deferred: InstallPrompt | null = null
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((f) => f())

export function startPwa() {
  if (typeof window === 'undefined') return
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as InstallPrompt
    tell()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    tell()
  })
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    window.addEventListener('load', () => void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined))
  }
}

export const canPrompt = () => deferred !== null

export async function promptInstall(): Promise<boolean> {
  const d = deferred
  if (!d) return false
  deferred = null
  tell()
  await d.prompt()
  return (await d.userChoice).outcome === 'accepted'
}

export function onInstallChange(f: () => void): () => void {
  listeners.add(f)
  return () => listeners.delete(f)
}
