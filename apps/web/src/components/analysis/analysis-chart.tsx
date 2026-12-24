"use client"

import { forwardRef, useMemo } from "react"
import ReactECharts from "echarts-for-react"
import type EChartsReactCore from "echarts-for-react/lib/core"

import { cn } from "@/lib/utils"
import { DEFAULT_PALETTE, usePalette } from "./palette"
import type { AnalysisResult, ChartType, ResultColumn } from "./types"

/**
 * Rendu d'un résultat d'analyse du moteur : chiffre clé, graphiques ECharts ou tableau.
 * Utilisé par les tableaux de bord, les rapports, l'assistant et les pages partagées.
 */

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

/** Les infobulles ECharts sont du HTML : les libellés viennent des données. */
function escapeHtml(text: string) {
  return String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

export function buildOption(result: AnalysisResult, chart: ChartType, colors: string[] = DEFAULT_PALETTE) {
  const d = dims(result)
  const m = measures(result)
  const rows = result.rows.slice(0, 200)
  const tooltipFormatter = (col: ResultColumn) => (v: unknown) => formatValue(num(v) ?? v, col)

  const base = {
    color: colors,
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
          progress: { show: true, width: 14, itemStyle: { color: colors[0] } },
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


  const name = (r: Record<string, unknown>, i = 0) => String(d[i] ? cell(r, d[i].key) ?? "—" : "")
  const value = (r: Record<string, unknown>, i = 0) => (m[i] ? num(cell(r, m[i].key)) : null)
  const valueFormatter = m[0] ? tooltipFormatter(m[0]) : undefined
  const label = { color: MUTED, fontSize: 11 }
  const axis = (i: number) => ({
    type: "value",
    splitLine: { lineStyle: { color: GRID } },
    axisLabel: { ...label, formatter: (v: number) => formatValue(v, m[i]) },
  })
  const categoryOf = (data: string[]) => ({ type: "category", data, axisLine: { lineStyle: { color: GRID } }, axisTick: { show: false }, axisLabel: { ...label, hideOverlap: true } })

  if (chart === "boxplot" && m.length >= 5) {
    return {
      ...base,
      legend: undefined,
      tooltip: {
        trigger: "item",
        formatter: (p: { name: string; dataIndex: number }) =>
          [escapeHtml(p.name), ...m.slice(0, 5).map((c, i) => `${escapeHtml(c.label)} : ${formatValue(value(rows[p.dataIndex], i), c)}`)].join("<br/>"),
      },
      xAxis: categoryOf(rows.map((r) => name(r))),
      yAxis: axis(0),
      series: [{ type: "boxplot", itemStyle: { color: `${colors[0]}2E`, borderColor: colors[0], borderWidth: 1.5 }, data: rows.map((r) => [0, 1, 2, 3, 4].map((i) => value(r, i))) }],
    }
  }
  if (chart === "scatter" && m.length >= 2) {
    const title = (i: number) => ({ name: m[i].label, nameLocation: "middle", nameGap: i ? 48 : 28, nameTextStyle: label })
    return {
      ...base,
      legend: undefined,
      grid: { ...base.grid, bottom: 22, left: 22 },
      tooltip: {
        trigger: "item",
        formatter: (p: { data: [number, number, string] }) => `${escapeHtml(p.data[2])}<br/>${escapeHtml(m[0].label)} : ${formatValue(p.data[0], m[0])}<br/>${escapeHtml(m[1].label)} : ${formatValue(p.data[1], m[1])}`,
      },
      xAxis: { ...axis(0), ...title(0), scale: true },
      yAxis: { ...axis(1), ...title(1), scale: true },
      series: [{ type: "scatter", symbolSize: 12, itemStyle: { opacity: 0.75 }, data: rows.map((r) => [value(r, 0), value(r, 1), name(r)]) }],
    }
  }
  if (chart === "combo" && m.length >= 2 && d.length === 1) {
    return {
      ...base,
      tooltip: { trigger: "axis", valueFormatter },
      xAxis: categoryOf(rows.map((r) => name(r))),
      yAxis: [axis(0), { ...axis(1), splitLine: { show: false } }],
      series: [
        { name: m[0].label, type: "bar", barMaxWidth: 28, itemStyle: { borderRadius: [4, 4, 0, 0] }, data: rows.map((r) => value(r)) },
        { name: m[1].label, type: "line", smooth: true, symbolSize: 6, yAxisIndex: 1, itemStyle: { color: colors[2] }, data: rows.map((r) => value(r, 1)) },
      ],
    }
  }
  if (chart === "radar" && d.length === 1 && rows.length >= 3) {
    const few = rows.slice(0, 12)
    const max = Math.max(...few.flatMap((r) => m.map((_, i) => value(r, i) ?? 0)), 0) || 1
    return {
      ...base,
      tooltip: { trigger: "item", valueFormatter },
      radar: { indicator: few.map((r) => ({ name: name(r), max })), axisName: label, splitArea: { show: false }, splitLine: { lineStyle: { color: GRID } }, axisLine: { lineStyle: { color: GRID } } },
      series: [{ type: "radar", areaStyle: { opacity: 0.12 }, data: m.map((c, i) => ({ name: c.label, value: few.map((r) => value(r, i) ?? 0) })) }],
    }
  }
  if (chart === "funnel" || chart === "treemap") {
    const data = rows.map((r) => ({ name: d.map((_, i) => name(r, i)).join(" · "), value: value(r) })).filter((x) => (x.value ?? 0) > 0)
    return {
      ...base,
      legend: undefined,
      tooltip: { trigger: "item", valueFormatter },
      series: [
        chart === "funnel"
          ? { type: "funnel", left: "6%", right: "6%", top: 8, bottom: 8, minSize: "6%", gap: 2, sort: "descending", label: { position: "inside", color: "#fff", fontSize: 12 }, data: data.slice(0, 12) }
          : { type: "treemap", left: 0, right: 0, top: 0, bottom: 0, roam: false, nodeClick: false, breadcrumb: { show: false }, itemStyle: { gapWidth: 2, borderWidth: 0 }, label: { fontSize: 12 }, data },
      ],
    }
  }
  if (chart === "heatmap" && d.length >= 2) {
    const cells = result.rows.slice(0, 1000)
    const xs = [...new Set(cells.map((r) => name(r)))]
    const ys = [...new Set(cells.map((r) => name(r, 1)))].slice(0, 40)
    const data = cells.map((r) => [xs.indexOf(name(r)), ys.indexOf(name(r, 1)), value(r)]).filter((c) => (c[1] as number) >= 0 && c[2] !== null)
    const all = data.map((c) => c[2] as number)
    return {
      ...base,
      legend: undefined,
      grid: { ...base.grid, top: 8, bottom: 44 },
      tooltip: { trigger: "item", formatter: (p: { data: [number, number, number] }) => `${escapeHtml(xs[p.data[0]])} · ${escapeHtml(ys[p.data[1]])}<br/>${formatValue(p.data[2], m[0])}` },
      xAxis: categoryOf(xs),
      yAxis: categoryOf(ys),
      visualMap: { min: Math.min(...all, 0), max: Math.max(...all, 1), calculable: true, orient: "horizontal", left: "center", bottom: 0, itemHeight: 120, textStyle: label, inRange: { color: ["#E0E7FF", "#818CF8", "#4338CA"] } },
      series: [{ type: "heatmap", data, itemStyle: { borderRadius: 2, borderWidth: 1, borderColor: "transparent" } }],
    }
  }
  if (chart === "waterfall" && d.length === 1) {
    const steps = rows.map((r) => value(r) ?? 0)
    const sums = steps.map((_, i) => steps.slice(0, i + 1).reduce((a, b) => a + b, 0))
    const total = sums.at(-1) ?? 0
    const spans = [...steps.map((v, i) => ({ from: sums[i] - v, to: sums[i], v })), { from: 0, to: total, v: total }]
    // Barre invisible jusqu'au bas de chaque marche ; les passages sous zéro sont coupés en deux.
    const part = (f: (s: { from: number; to: number }) => number) => spans.map((s) => f({ from: Math.min(s.from, s.to), to: Math.max(s.from, s.to) }))
    const fills = spans.map((s, i) => (i === spans.length - 1 ? colors[0] : s.v >= 0 ? colors[1] : colors[3]))
    const visible = (f: (s: { from: number; to: number }) => number) => part(f).map((v, i) => ({ value: v, itemStyle: { color: fills[i] } }))
    return {
      ...base,
      tooltip: { trigger: "item", formatter: (p: { name: string; dataIndex: number }) => `${escapeHtml(p.name)}<br/>${formatValue(spans[p.dataIndex].v, m[0])}` },
      xAxis: categoryOf([...rows.map((r) => name(r)), "Total"]),
      yAxis: axis(0),
      series: [
        { type: "bar", stack: "s", silent: true, itemStyle: { color: "transparent" }, barMaxWidth: 36, data: part((s) => (s.from > 0 ? s.from : s.to < 0 ? s.to : 0)) },
        { type: "bar", stack: "s", barMaxWidth: 36, data: visible((s) => (s.to > 0 ? s.to - Math.max(s.from, 0) : 0)) },
        { type: "bar", stack: "s", barMaxWidth: 36, data: visible((s) => (s.from < 0 ? s.from - Math.min(s.to, 0) : 0)) },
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

/** Atténue tout sauf la valeur choisie : barres et secteurs par opacité, courbes par un repère. */
function applyHighlight(option: ReturnType<typeof buildOption>, highlight: string | null | undefined, colors: string[]) {
  if (!highlight) return option
  const o = option as unknown as { xAxis?: { data?: string[] }; yAxis?: { data?: string[] }; series: Record<string, unknown>[] }
  const categories = o.xAxis?.data ?? o.yAxis?.data
  const series = o.series.map((s) => {
    const data = Array.isArray(s.data) ? s.data : []
    if (s.type === "line" && categories) {
      const i = categories.indexOf(highlight)
      return i < 0 ? s : { ...s, markLine: { silent: true, symbol: "none", label: { formatter: highlight, color: MUTED }, lineStyle: { color: colors[2], width: 2 }, data: [{ xAxis: i }] } }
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
  const type: ChartType = chart ?? result.chart ?? "table"
  const colors = usePalette()
  const option = useMemo(() => (type === "kpi" || type === "table" || type === "pivot" || type === "map" ? null : applyHighlight(buildOption(result, type, colors), highlight, colors)), [result, type, highlight, colors])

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
