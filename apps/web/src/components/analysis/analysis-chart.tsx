"use client"

import { forwardRef, useMemo } from "react"
import ReactECharts from "echarts-for-react"
import type EChartsReactCore from "echarts-for-react/lib/core"

import { cn } from "@/lib/utils"
import type { AnalysisResult, ChartType, ResultColumn } from "./types"

/**
 * Rendu d'un résultat d'analyse du moteur : chiffre clé, graphiques ECharts ou tableau.
 * Utilisé par les tableaux de bord, les rapports, l'assistant et les pages partagées.
 */

const PALETTE = ["#4338CA", "#0D9488", "#D97706", "#DB2777", "#2563EB", "#65A30D", "#7C3AED", "#475569"]
const MUTED = "#8C96AA"
const GRID = "rgba(140,150,170,0.18)"

const nf = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 })
const nf0 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 })
const pf = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 1 })

export type ValueFormat = "nombre" | "pourcentage" | "monnaie"

/** Formate une valeur selon le type de colonne du moteur (et le format d'indicateur éventuel). */
export function formatValue(value: unknown, col?: Pick<ResultColumn, "type">, format?: ValueFormat, unit?: string | null): string {
  if (value === null || value === undefined || value === "") return "—"
  if (typeof value !== "number") return String(value)
  if (col?.type === "percent" || format === "pourcentage") return pf.format(value)
  if (col?.type === "points") return `${value > 0 ? "+" : ""}${nf.format(value * 100)} pts`
  const text = col?.type === "integer" ? nf0.format(value) : nf.format(value)
  return unit ? `${text} ${unit}` : text
}

function dims(result: AnalysisResult) {
  return result.columns.filter((c) => c.role === "dimension")
}

/** Mesures affichables : en comparaison, seulement les colonnes A et B. */
function measures(result: AnalysisResult) {
  const all = result.columns.filter((c) => c.role === "measure")
  const ab = all.filter((c) => c.compare === "a" || c.compare === "b")
  return ab.length ? ab : all.filter((c) => !c.compare)
}

function cell(row: Record<string, unknown>, key: string) {
  return row[key]
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null
}

export function buildOption(result: AnalysisResult, chart: ChartType) {
  const d = dims(result)
  const m = measures(result)
  const rows = result.rows.slice(0, 200)
  const tooltipFormatter = (col: ResultColumn) => (v: unknown) => formatValue(num(v) ?? v, col)

  const base = {
    color: PALETTE,
    animationDuration: 250,
    textStyle: { fontFamily: "inherit" },
    grid: { left: 8, right: 12, top: m.length > 1 || d.length > 1 ? 36 : 16, bottom: 4, containLabel: true },
    legend:
      m.length > 1 || d.length > 1
        ? { top: 0, left: 0, type: "scroll", icon: "roundRect", itemWidth: 10, itemHeight: 10, textStyle: { color: MUTED, fontSize: 12 } }
        : undefined,
  }

  if (chart === "pie" || chart === "donut") {
    const dim = d[0]
    const mea = m[0]
    return {
      ...base,
      legend: { bottom: 0, type: "scroll", icon: "circle", textStyle: { color: MUTED, fontSize: 12 } },
      tooltip: { trigger: "item", valueFormatter: mea ? tooltipFormatter(mea) : undefined },
      series: [
        {
          type: "pie",
          radius: chart === "donut" ? ["45%", "70%"] : "70%",
          center: ["50%", "45%"],
          itemStyle: { borderRadius: 4, borderColor: "transparent", borderWidth: 2 },
          label: { color: MUTED, fontSize: 11 },
          data: rows.map((r) => ({ name: String(dim ? cell(r, dim.key) ?? "—" : ""), value: mea ? num(cell(r, mea.key)) : null })),
        },
      ],
    }
  }

  if (chart === "gauge") {
    const mea = m[0]
    const v = mea && rows[0] ? num(cell(rows[0], mea.key)) ?? 0 : 0
    const pct = mea?.type === "percent"
    return {
      series: [
        {
          type: "gauge",
          min: 0,
          max: pct ? 1 : Math.max(1, Math.ceil(v * 1.25)),
          progress: { show: true, width: 14, itemStyle: { color: PALETTE[0] } },
          axisLine: { lineStyle: { width: 14, color: [[1, GRID]] } },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: { show: false },
          pointer: { show: false },
          detail: { valueAnimation: true, fontSize: 24, color: "inherit", formatter: () => formatValue(v, mea) },
          data: [{ value: v }],
        },
      ],
    }
  }

  const horizontal = chart === "horizontal_bar"
  const seriesType = chart === "line" || chart === "area" ? "line" : "bar"
  const stacked = chart === "stacked_bar"

  let categories: string[]
  let series: Record<string, unknown>[]

  if (d.length >= 2 && m.length >= 1) {
    // Deux regroupements : le premier en abscisse, le second en séries.
    const [d0, d1] = d
    const mea = m[0]
    categories = [...new Set(rows.map((r) => String(cell(r, d0.key) ?? "—")))]
    const groups = [...new Set(rows.map((r) => String(cell(r, d1.key) ?? "—")))].slice(0, 12)
    series = groups.map((g) => ({
      name: g,
      type: seriesType,
      stack: stacked || seriesType === "bar" ? "total" : undefined,
      areaStyle: chart === "area" ? { opacity: 0.15 } : undefined,
      smooth: seriesType === "line",
      barMaxWidth: 28,
      data: categories.map((c) => {
        const row = rows.find((r) => String(cell(r, d0.key) ?? "—") === c && String(cell(r, d1.key) ?? "—") === g)
        return row ? num(cell(row, mea.key)) : null
      }),
    }))
  } else {
    const d0 = d[0]
    categories = rows.map((r) => (d0 ? String(cell(r, d0.key) ?? "—") : result.title ?? ""))
    series = m.map((mea) => ({
      name: mea.label,
      type: seriesType,
      stack: stacked ? "total" : undefined,
      areaStyle: chart === "area" ? { opacity: 0.15 } : undefined,
      smooth: seriesType === "line",
      symbolSize: 6,
      barMaxWidth: 28,
      itemStyle: seriesType === "bar" ? { borderRadius: horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0] } : undefined,
      data: rows.map((r) => num(cell(r, mea.key))),
    }))
  }

  const valueAxis = {
    type: "value",
    splitLine: { lineStyle: { color: GRID } },
    axisLabel: { color: MUTED, fontSize: 11, formatter: (v: number) => formatValue(v, m[0]) },
  }
  const categoryAxis = {
    type: "category",
    data: categories,
    axisLine: { lineStyle: { color: GRID } },
    axisTick: { show: false },
    axisLabel: { color: MUTED, fontSize: 11, hideOverlap: true },
    inverse: horizontal,
  }

  return {
    ...base,
    tooltip: { trigger: "axis", valueFormatter: m[0] ? tooltipFormatter(m[0]) : undefined },
    xAxis: horizontal ? valueAxis : categoryAxis,
    yAxis: horizontal ? categoryAxis : valueAxis,
    series,
  }
}

/** Chiffre clé (avec écart si le résultat est une comparaison). */
export function KpiValue({ result, format, unit, className }: { result: AnalysisResult; format?: ValueFormat; unit?: string | null; className?: string }) {
  const row = result.rows[0] ?? {}
  const cols = result.columns.filter((c) => c.role === "measure")
  const main = cols.find((c) => c.compare === "b") ?? cols.find((c) => !c.compare) ?? cols[0]
  const pct = cols.find((c) => c.compare === "pct")
  const delta = pct ? num(row[pct.key]) : null
  return (
    <div className={cn("flex flex-col justify-center gap-1", className)}>
      <span className="text-3xl font-semibold tracking-tight tabular-nums">{main ? formatValue(row[main.key], main, format, unit) : "—"}</span>
      {delta !== null && (
        <span className={cn("text-sm font-medium tabular-nums", delta > 0 ? "text-success" : delta < 0 ? "text-destructive" : "text-muted-foreground")}>
          {delta > 0 ? "▲" : delta < 0 ? "▼" : "■"} {pf.format(Math.abs(delta))} vs période précédente
        </span>
      )}
    </div>
  )
}

/** Tableau des résultats (toutes les colonnes, y compris écarts de comparaison). */
export function ResultTable({ result, maxRows = 100, className }: { result: AnalysisResult; maxRows?: number; className?: string }) {
  const rows = result.rows.slice(0, maxRows)
  return (
    <div className={cn("overflow-auto rounded-lg border", className)}>
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-muted/60 backdrop-blur">
          <tr>
            {result.columns.map((c) => (
              <th key={c.key} scope="col" className={cn("px-3 py-2 text-left font-medium whitespace-nowrap text-muted-foreground", c.role === "measure" && "text-right")}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t">
              {result.columns.map((c) => (
                <td key={c.key} className={cn("px-3 py-1.5 whitespace-nowrap", c.role === "measure" && "text-right tabular-nums")}>
                  {formatValue(r[c.key], c)}
                </td>
              ))}
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={result.columns.length || 1} className="px-3 py-6 text-center text-muted-foreground">
                Aucun résultat pour ces critères.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {result.row_count > rows.length && (
        <p className="border-t px-3 py-2 text-xs text-muted-foreground">
          {nf0.format(rows.length)} lignes affichées sur {nf0.format(result.row_count)}.
        </p>
      )}
    </div>
  )
}

type Props = {
  result: AnalysisResult
  /** Type forcé ; sinon celui proposé par le moteur. */
  chart?: ChartType
  height?: number
  format?: ValueFormat
  unit?: string | null
  className?: string
  ariaLabel?: string
}

/**
 * Affiche un résultat selon son type. Le `ref` donne accès à l'instance ECharts
 * (export PNG : `ref.current?.getEchartsInstance().getDataURL()`).
 */
export const AnalysisChart = forwardRef<EChartsReactCore, Props>(function AnalysisChart(
  { result, chart, height = 280, format, unit, className, ariaLabel },
  ref
) {
  const type: ChartType = chart ?? result.chart ?? "table"
  const option = useMemo(() => (type === "kpi" || type === "table" || type === "pivot" || type === "map" ? null : buildOption(result, type)), [result, type])

  if (type === "kpi") return <KpiValue result={result} format={format} unit={unit} className={className} />
  if (!option) return <ResultTable result={result} className={className} />
  if (result.rows.length === 0) {
    return (
      <div className={cn("grid place-items-center text-sm text-muted-foreground", className)} style={{ height }}>
        Aucune donnée pour ces critères.
      </div>
    )
  }
  return (
    <div role="img" aria-label={ariaLabel ?? result.title ?? "Graphique"} className={className}>
      <ReactECharts ref={ref} option={option} style={{ height, width: "100%" }} notMerge lazyUpdate opts={{ renderer: "canvas" }} />
    </div>
  )
})
