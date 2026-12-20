import { cn } from "@/lib/utils"

/** Score de qualité sur 100, coloré selon le niveau. */
export function QualityPill({ score, className }: { score: number | null; className?: string }) {
  if (score === null || score === undefined) {
    return <span className={cn("rounded-full border px-2 py-0.5 text-xs text-muted-foreground", className)}>Audit…</span>
  }
  const value = Math.round(Number(score))
  const tone =
    value >= 90 ? "text-success border-success/30 bg-success/10" : value >= 70 ? "text-severity-major border-severity-major/30 bg-severity-major/10" : "text-severity-blocking border-severity-blocking/30 bg-severity-blocking/10"
  return (
    <span className={cn("rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums", tone, className)} title="Score de qualité">
      {value}/100
    </span>
  )
}
