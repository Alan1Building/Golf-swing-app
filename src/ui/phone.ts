import { useEffect, useState } from 'react'

/**
 * Phones (and small tablets held upright) get their own layout: one screen at a
 * time, picked from a tab bar at the bottom, instead of the side-by-side panels.
 * Keep this in step with the breakpoint in phone.css.
 */
export const PHONE_QUERY = '(max-width: 960px)'

/** The phone screens. Record isn't one: it opens the camera over everything. */
export type PhoneTab = 'session' | 'watch' | 'tools' | 'clips'

const matches = () => typeof window !== 'undefined' && !!window.matchMedia?.(PHONE_QUERY).matches

/** True while the window is phone sized. */
export function usePhone(): boolean {
  const [phone, setPhone] = useState(matches)
  useEffect(() => {
    const mq = window.matchMedia?.(PHONE_QUERY)
    if (!mq) return
    const on = () => setPhone(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return phone
}

/** Running from the home screen, as an installed app. */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return !!window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

/** iPhone or iPad Safari, which installs from the Share menu instead of a prompt. */
export function isIOS(ua = typeof navigator === 'undefined' ? '' : navigator.userAgent, touchPoints = typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints): boolean {
  // iPadOS reports itself as a Mac, but Macs have no touch screen.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)
}
