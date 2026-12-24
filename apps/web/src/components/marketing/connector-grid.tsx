import { ConnectorMark } from "@/components/sources/connector-mark"
import { CONNECTORS } from "@/lib/connections"

export function ConnectorGrid() {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {CONNECTORS.map((c) => (
        <li key={c.id} className="flex min-w-0 items-center gap-3 rounded-xl border bg-card p-3 shadow-soft">
          <ConnectorMark connector={c} />
          <span className="min-w-0 text-sm font-medium">{c.label}</span>
        </li>
      ))}
    </ul>
  )
}
