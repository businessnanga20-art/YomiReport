"use client"

import { AlertTriangleIcon, ArrowDownRightIcon, ArrowRightIcon, ArrowUpRightIcon, TargetIcon } from "lucide-react"

import { AnalysisChart } from "@/components/analysis/analysis-chart"
import type { AnalysisResult, ChartType } from "@/components/analysis/types"
import { cn } from "@/lib/utils"
import {
  type Direction,
  type IndicatorFormat,
  type IndicatorStatus,
  STATUS_LABELS,
  formatIndicatorValue,
  formatPct,
  formatTarget,
  trendTone,
} from "./format"

export type IndicatorView = {
  id: string
  name: string
  format: IndicatorFormat
  unit: string | null
  target: number | null
  direction: Direction
  datasetName: string | null
  description?: string | null
  chart: ChartType
  isAuto: boolean
}

export type IndicatorComputed = {
  ok: boolean
  error?: string
  kind?: "value" | "table"
  value?: number | null
  previous?: number | null
  pct?: number | null
  periods?: { a?: { label?: string }; b?: { label?: string } } | null
  status?: IndicatorStatus | null
  progress?: number | null
  result?: AnalysisResult
}

export const STATUS_DOT: Record<IndicatorStatus, string> = {
  vert: "bg-success",
  orange: "bg-severity-major",
  rouge: "bg-severity-blocking",
}

/** Variation avec flèche et couleur selon le sens de l'indicateur. */
export function Trend({ pct, direction, suffix, className }: { pct: number | null | undefined; direction: Direction; suffix?: string; className?: string }) {
  if (pct === null || pct === undefined) return null
  const tone = trendTone(pct, direction)
  const Icon = tone === "flat" ? ArrowRightIcon : pct > 0 ? ArrowUpRightIcon : ArrowDownRightIcon
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-sm font-medium tabular-nums",
        tone === "up-good" || tone === "down-good" ? "text-success" : tone === "flat" ? "text-muted-foreground" : "text-severity-blocking",
        className
      )}
    >
      <Icon className="size-4" aria-hidden />
      {formatPct(pct)}
      {suffix && <span className="font-normal text-muted-foreground">{suffix}</span>}
    </span>
  )
}

export function IndicatorCard({ indicator, computed, actions }: { indicator: IndicatorView; computed?: IndicatorComputed; actions?: React.ReactNode }) {
  const table = computed?.ok && computed.kind === "table" && computed.result
  const status = computed?.ok ? computed.status ?? null : null
  const progress = computed?.progress
  return (
    <article
      className={cn("group flex min-w-0 flex-col rounded-xl border bg-card p-5 shadow-soft transition-colors hover:border-foreground/15", table && "sm:col-span-2")}
      aria-label={indicator.name}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-medium">
            {status && <span className={cn("size-2 shrink-0 rounded-full", STATUS_DOT[status])} title={STATUS_LABELS[status]} aria-label={STATUS_LABELS[status]} />}
            <span className="truncate" title={indicator.name}>
              {indicator.name}
            </span>
          </h3>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {indicator.datasetName ?? "Jeu de données indisponible"}
            {indicator.isAuto ? " · Bibliothèque" : " · Personnalisé"}
          </p>
        </div>
        {actions}
      </div>

      {!computed ? (
        <div className="mt-4 h-9 w-32 animate-pulse rounded-md bg-muted" />
      ) : !computed.ok ? (
        <p className="mt-4 flex items-start gap-2 text-sm text-severity-blocking">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{computed.error ?? "Calcul impossible."}</span>
        </p>
      ) : table ? (
        <div className="mt-3">
          <AnalysisChart result={computed.result!} chart={indicator.chart === "kpi" ? "bar" : indicator.chart} height={200} format={indicator.format} unit={indicator.unit} />
        </div>
      ) : (
        <div className="mt-3 space-y-1.5">
          <p className="text-3xl font-semibold tracking-tight tabular-nums">{formatIndicatorValue(computed.value, indicator.format, indicator.unit)}</p>
          {computed.pct !== undefined && computed.pct !== null ? (
            <Trend
              pct={computed.pct}
              direction={indicator.direction}
              suffix={computed.periods?.a?.label ? ` vs ${computed.periods.a.label}` : " vs période précédente"}
            />
          ) : (
            computed.periods?.b?.label && <p className="text-xs text-muted-foreground">{computed.periods.b.label}</p>
          )}
        </div>
      )}

      {indicator.target !== null && computed?.ok && !table && (
        <div className="mt-4 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <TargetIcon className="size-3.5" aria-hidden />
              Cible : {formatTarget(indicator.target, indicator.format, indicator.unit)}
            </span>
            {typeof progress === "number" && <span className="tabular-nums">{formatPct(progress).replace("+", "")}</span>}
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="presentation">
            <div
              className={cn("h-full rounded-full transition-all", status ? STATUS_DOT[status] : "bg-primary")}
              style={{ width: `${Math.max(0, Math.min(100, (progress ?? 0) * 100))}%` }}
            />
          </div>
        </div>
      )}
      {indicator.description && <p className="mt-3 line-clamp-2 text-xs text-muted-foreground">{indicator.description}</p>}
    </article>
  )
}
