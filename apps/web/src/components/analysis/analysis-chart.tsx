"use client"

import { forwardRef, useMemo, useSyncExternalStore } from "react"
import ReactECharts from "echarts-for-react"
import type EChartsReactCore from "echarts-for-react/lib/core"

import { cn } from "@/lib/utils"
import { resolveChart } from "./chart-catalog"
import { type ChartTheme, LIGHT_THEME, type ValueFormat, adaptPalette, buildOption, formatValue, num, spokenValue } from "./chart-options"
import { CountryMap } from "./country-map"
import { usePalette } from "./palette"
import { PivotTable } from "./pivot-table"
import type { AnalysisResult, ChartType } from "./types"

export { type ValueFormat, formatValue } from "./chart-options"

/**
 * Rendu d'un résultat d'analyse du moteur : chiffre clé, graphiques ECharts ou tableau.
 * Utilisé par les tableaux de bord, les rapports, l'assistant et les pages partagées.
 */

const nf0 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 })
const pf = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 1 })

const DARK_THEME: ChartTheme = { ...LIGHT_THEME, ink: "#E6E9F2", muted: "#8C96AA", grid: "#232A3A", surface: "#11151F" }

function watchTheme(callback: () => void) {
  const observer = new MutationObserver(callback)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
  return () => observer.disconnect()
}

/** Encres et surface du thème actif (le canevas ne lit pas les variables CSS). */
export function useChartTheme(): ChartTheme {
  const dark = useSyncExternalStore(watchTheme, () => document.documentElement.classList.contains("dark"), () => false)
  return useMemo(() => {
    const font = typeof window === "undefined" ? LIGHT_THEME.font : getComputedStyle(document.body).fontFamily || LIGHT_THEME.font
    return { ...(dark ? DARK_THEME : LIGHT_THEME), font }
  }, [dark])
}

/** Atténue tout sauf la valeur choisie : barres et secteurs par opacité, courbes par un repère. */
function applyHighlight(option: ReturnType<typeof buildOption>, highlight: string | null | undefined, colors: string[], muted: string) {
  if (!highlight) return option
  const o = option as unknown as { xAxis?: { data?: string[] }; yAxis?: { data?: string[] }; series: Record<string, unknown>[] }
  const categories = o.xAxis?.data ?? o.yAxis?.data
  const series = o.series.map((s) => {
    const data = Array.isArray(s.data) ? s.data : []
    if (s.type === "line" && categories) {
      const i = categories.indexOf(highlight)
      return i < 0 ? s : { ...s, markLine: { silent: true, symbol: "none", label: { formatter: highlight, color: muted }, lineStyle: { color: colors[2], width: 2 }, data: [{ xAxis: i }] } }
    }
    if (!["bar", "pie", "funnel", "treemap"].includes(String(s.type))) return s
    return {
      ...s,
      data: data.map((v, i) => {
        const point = (v && typeof v === "object" ? v : { value: v }) as { name?: string; value: unknown; itemStyle?: object }
        const own = categories ? categories[i] : point.name
        return own === highlight ? point : { ...point, itemStyle: { ...point.itemStyle, opacity: 0.25 } }
      }),
    }
  })
  return { ...option, series } as typeof option
}

/** Chiffre clé (avec écart si le résultat est une comparaison). */
export function KpiValue({ result, format, unit, className }: { result: AnalysisResult; format?: ValueFormat; unit?: string | null; className?: string }) {
  const row = result.rows[0] ?? {}
  const cols = result.columns.filter((c) => c.role === "measure")
  const main = cols.find((c) => c.compare === "b") ?? cols.find((c) => !c.compare) ?? cols[0]
  const spoken = main ? spokenValue(row[main.key], main, format) : null
  const pct = cols.find((c) => c.compare === "pct")
  const delta = pct ? num(row[pct.key]) : null
  return (
    <div className={cn("flex flex-col justify-center gap-1", className)}>
      {spoken && main ? (
        <>
          <span className="text-2xl font-semibold tracking-tight tabular-nums">{spoken}</span>
          <span className="text-xs text-muted-foreground tabular-nums">{formatValue(row[main.key], main, format, unit)}</span>
        </>
      ) : (
        <span className="text-3xl font-semibold tracking-tight tabular-nums">{main ? formatValue(row[main.key], main, format, unit) : "—"}</span>
      )}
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
  /** Catégorie ou période à mettre en évidence ; les autres sont atténuées. */
  highlight?: string | null
}

/**
 * Affiche un résultat selon son type. Le `ref` donne accès à l'instance ECharts
 * (export PNG : `ref.current?.getEchartsInstance().getDataURL()`).
 */
export const AnalysisChart = forwardRef<EChartsReactCore, Props>(function AnalysisChart(
  { result, chart, height = 280, format, unit, className, ariaLabel, highlight },
  ref
) {
  const type = resolveChart(result, chart)
  const palette = usePalette()
  const theme = useChartTheme()
  const colors = useMemo(() => adaptPalette(palette, theme), [palette, theme])
  const option = useMemo(
    () => (type === "kpi" || type === "table" || type === "pivot" || type === "map" ? null : applyHighlight(buildOption({ result, chart: type, colors, theme, unit, format }), highlight, colors, theme.muted)),
    [result, type, highlight, colors, theme, unit, format]
  )

  if (type === "kpi") return <KpiValue result={result} format={format} unit={unit} className={className} />
  if (type === "pivot") return <PivotTable result={result} className={className} />
  if (type === "map") return <CountryMap ref={ref} result={result} height={height} className={className} unit={unit} format={format} ariaLabel={ariaLabel} />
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
