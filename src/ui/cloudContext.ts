import { createContext, useContext } from 'react'
import type { CloudRecord } from './cloud'

export type Cloud = {
  /** True when this build or device has a cloud service address. */
  enabled: boolean
  /** Sessions on offer, uploading, being split or done, newest first. */
  records: CloudRecord[]
  start: (sourceId: string) => void
  dismiss: (sourceId: string) => void
  notify: (sourceId: string) => Promise<boolean>
  canNotify: boolean
}

export const CloudContext = createContext<Cloud | null>(null)

export function useCloud(): Cloud {
  const c = useContext(CloudContext)
  if (!c) throw new Error('useCloud needs a CloudProvider')
  return c
}
