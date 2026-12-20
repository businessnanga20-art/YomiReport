import { cn } from "@/lib/utils"

/**
 * Jauge de consommation : normale, avertissement à 80 %, bloquée à 100 %.
 * `max` null = illimité.
 */
export function UsageMeter({
  label,
  used,
  max,
  format = (v) => new Intl.NumberFormat("fr-FR").format(v),
  className,
}: {
  label: string
  used: number
  max: number | null | undefined
  format?: (value: number) => string
  className?: string
}) {
  const ratio = max ? Math.min(1, used / max) : 0
  const tone = !max ? "ok" : used >= max ? "full" : used >= max * 0.8 ? "warn" : "ok"
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground tabular-nums">
          {format(used)} {max ? `/ ${format(max)}` : "· illimité"}
        </span>
      </div>
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(ratio * 100)}
      >
        <div
          className={cn(
            "h-full rounded-full transition-all",
            tone === "ok" && "bg-primary",
            tone === "warn" && "bg-severity-major",
            tone === "full" && "bg-severity-blocking"
          )}
          style={{ width: `${Math.max(ratio * 100, used > 0 ? 2 : 0)}%` }}
        />
      </div>
      {tone === "warn" && <p className="text-xs text-severity-major">Plus de 80 % de la limite utilisée.</p>}
      {tone === "full" && (
        <p className="text-xs text-severity-blocking">Limite atteinte : passez à une formule supérieure pour continuer.</p>
      )}
    </div>
  )
}
