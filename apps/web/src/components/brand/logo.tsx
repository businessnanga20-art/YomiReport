import { cn } from "@/lib/utils"

/**
 * Monogramme YomiReport : un « Y » formé de barres de graphique montantes.
 * Les deux branches du Y sont deux barres inclinées qui convergent vers
 * une tige centrale ; trois paliers rappellent un histogramme croissant.
 */
export function LogoMark({ className, title = "YomiReport" }: { className?: string; title?: string }) {
  // Le fond dégradé est en CSS (et non en <linearGradient id>) : un identifiant SVG
  // dupliqué dans un élément masqué rendrait le logo invisible ailleurs dans la page.
  return (
    <svg
      viewBox="0 0 32 32"
      className={cn(
        "size-7 shrink-0 rounded-[25%] bg-linear-to-tr from-brand to-brand-accent",
        className
      )}
      role="img"
      aria-label={title}
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Barres montantes formant le Y */}
      <rect x="7" y="17" width="4" height="8" rx="1.5" fill="white" opacity="0.55" />
      <rect x="14" y="13" width="4" height="12" rx="1.5" fill="white" />
      <rect x="21" y="7" width="4" height="18" rx="1.5" fill="white" opacity="0.8" />
      {/* Branches du Y */}
      <path
        d="M9 9.5 L16 15.5 L23 9.5"
        fill="none"
        stroke="white"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.95"
      />
    </svg>
  )
}

export function Logo({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark className={markClassName} />
      <span className="text-[17px] font-semibold tracking-tight">
        Yomi<span className="text-muted-foreground font-medium">Report</span>
      </span>
    </span>
  )
}
