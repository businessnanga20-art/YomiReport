"use client"

import ReactECharts from "echarts-for-react"

/** Palette des graphiques (section 12.2). */
const PALETTE = ["#4338CA", "#0D9488", "#D97706", "#DB2777", "#2563EB", "#65A30D", "#7C3AED", "#475569"]
const MUTED = "#8C96AA"
const GRID = "rgba(140,150,170,0.18)"

const nf = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 })

export type Series = { name: string; data: number[]; type?: "bar" | "line"; stack?: string }

/** Graphique d'évolution mensuelle (barres et/ou courbes), lisible en clair et en sombre. */
export function TrendChart({
  months,
  series,
  height = 260,
  valueSuffix = "",
  ariaLabel,
}: {
  months: string[]
  series: Series[]
  height?: number
  valueSuffix?: string
  ariaLabel: string
}) {
  const option = {
    color: PALETTE,
    animationDuration: 200,
    grid: { left: 8, right: 8, top: 36, bottom: 4, containLabel: true },
    legend: { top: 0, left: 0, icon: "roundRect", itemWidth: 10, itemHeight: 10, textStyle: { color: MUTED, fontSize: 12 } },
    tooltip: {
      trigger: "axis",
      valueFormatter: (v: number) => `${nf.format(Number(v))}${valueSuffix}`,
    },
    xAxis: {
      type: "category",
      data: months,
      axisLine: { lineStyle: { color: GRID } },
      axisTick: { show: false },
      axisLabel: { color: MUTED, fontSize: 11 },
    },
    yAxis: {
      type: "value",
      splitLine: { lineStyle: { color: GRID } },
      axisLabel: { color: MUTED, fontSize: 11, formatter: (v: number) => nf.format(v) },
    },
    series: series.map((s) => ({
      name: s.name,
      type: s.type ?? "bar",
      stack: s.stack,
      data: s.data,
      smooth: s.type === "line",
      symbolSize: 6,
      barMaxWidth: 22,
      itemStyle: s.type === "line" ? undefined : { borderRadius: [4, 4, 0, 0] },
    })),
  }
  return (
    <div role="img" aria-label={ariaLabel}>
      <ReactECharts option={option} style={{ height }} notMerge lazyUpdate opts={{ renderer: "svg" }} />
    </div>
  )
}
