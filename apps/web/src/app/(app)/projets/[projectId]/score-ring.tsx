import { cn } from "@/lib/utils"

export function scoreTone(score: number | null | undefined) {
  if (score === null || score === undefined) return "text-muted-foreground"
  return score >= 90 ? "text-success" : score >= 70 ? "text-severity-major" : "text-severity-blocking"
}

export function scoreBar(score: number | null | undefined) {
  if (score === null || score === undefined) return "bg-muted-foreground/30"
  return score >= 90 ? "bg-success" : score >= 70 ? "bg-severity-major" : "bg-severity-blocking"
}

/** Jauge circulaire du score de qualité (sur 100). */
export function ScoreRing({ score, size = 132, className }: { score: number | null; size?: number; className?: string }) {
  const stroke = 10
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const value = score === null ? 0 : Math.max(0, Math.min(100, Number(score)))
  return (
    <div className={cn("relative shrink-0", className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-muted" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - value / 100)}
          className={cn("stroke-current transition-[stroke-dashoffset] duration-500", scoreTone(score))}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={cn("text-3xl font-semibold tracking-tight tabular-nums", scoreTone(score))}>
          {score === null ? "—" : Math.round(value)}
        </span>
        <span className="text-xs text-muted-foreground">sur 100</span>
      </div>
    </div>
  )
}
