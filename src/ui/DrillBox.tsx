import { Dumbbell } from 'lucide-react'
import type { Drill } from '../lib/coaching'

/** A short practice: its name and what it feels like, with the steps a tap away. */
export default function DrillBox({ drill }: { drill: Drill }) {
  return (
    <details className="drill">
      <summary>
        <Dumbbell size={13} aria-hidden /> <span className="drill-tag">Practise</span> {drill.name}
      </summary>
      <ol>
        {drill.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p className="drill-feel">
        <b>Feel:</b> {drill.feel}
      </p>
    </details>
  )
}

