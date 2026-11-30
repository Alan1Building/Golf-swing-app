import type { ReactNode } from 'react'

export function Switch({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: string }) {
  return (
    <label className="switch-row" title={hint}>
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        className={checked ? 'switch on' : 'switch'}
        onClick={() => onChange(!checked)}
      >
        <span />
      </button>
    </label>
  )
}

export function Seg<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: { value: T; label: ReactNode; badge?: string }[]
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)} role="radio" aria-checked={o.value === value}>
          {o.label}
          {o.badge && <small>{o.badge}</small>}
        </button>
      ))}
    </div>
  )
}

export function Card({ title, icon, children, accent, right }: { title?: ReactNode; icon?: ReactNode; children: ReactNode; accent?: boolean; right?: ReactNode }) {
  return (
    <section className={accent ? 'card accent' : 'card'}>
      {title && (
        <h3 className="card-title">
          {icon}
          <span>{title}</span>
          {right && <span className="card-right">{right}</span>}
        </h3>
      )}
      {children}
    </section>
  )
}
