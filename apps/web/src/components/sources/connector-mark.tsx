import type { Connector } from "@/lib/connections"

/** Pastille d'un connecteur : initiales sur la couleur du service (sans reproduire de logo). */
export function ConnectorMark({ connector }: { connector?: Pick<Connector, "mark" | "color"> }) {
  return (
    <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-semibold text-white" style={{ backgroundColor: connector?.color ?? "#64748b" }}>
      {connector?.mark ?? "?"}
    </span>
  )
}
