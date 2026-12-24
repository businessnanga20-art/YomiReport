import type { AnalysisResult, ChartType, ResultColumn } from "./types"

/**
 * Options ECharts de chaque modèle de graphique. Règles communes : une seule couleur
 * quand il n'y a qu'une série, étiquettes seulement quand elles tiennent, axes discrets,
 * libellés dans l'encre du texte et jamais dans la couleur de la série.
 */

export type ChartTheme = { ink: string; muted: string; grid: string; surface: string; font: string }
export const LIGHT_THEME: ChartTheme = { ink: "#0E1220", muted: "#5B6475", grid: "#E3E7EF", surface: "#FFFFFF", font: "Inter, system-ui, sans-serif" }

export type ValueFormat = "nombre" | "pourcentage" | "monnaie"
type Row = Record<string, unknown>
type Series = { name: string; data: (number | null)[] }

const OTHERS = "Autres"
const NEUTRAL = "#94A3B8"
const MAX_SERIES = 7

const nf = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 })
const nf0 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 })
const cf = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 })
const pf = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 1 })
const pf0 = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 0 })

/** Formate une valeur selon le type de colonne du moteur (et le format d'indicateur éventuel). */
export function formatValue(value: unknown, col?: Pick<ResultColumn, "type">, format?: ValueFormat, unit?: string | null): string {
  if (value === null || value === undefined || value === "") return "—"
  if (typeof value !== "number") return String(value)
  if (col?.type === "percent" || format === "pourcentage") return pf.format(value)
  if (col?.type === "points") return `${value > 0 ? "+" : ""}${nf.format(value * 100)} pts`
  const text = col?.type === "integer" || Math.abs(value) >= 10_000 ? nf0.format(value) : nf.format(value)
  return unit ? `${text} ${unit}` : text
}

const words = new Intl.NumberFormat("fr-FR", { notation: "compact", compactDisplay: "long", minimumFractionDigits: 0, maximumFractionDigits: 2 })

/** Grand nombre dit simplement (« 10,25 milliards ») ; null si le nombre se lit très bien en entier. */
export function spokenValue(value: unknown, col?: Pick<ResultColumn, "type">, format?: ValueFormat): string | null {
  if (typeof value !== "number" || Math.abs(value) < 1_000_000 || col?.type === "percent" || col?.type === "points" || format === "pourcentage") return null
  return words.format(value)
}

/** Version courte pour les axes et les étiquettes : 1,2 M · 350 k · 45 %. */
export function shortValue(value: unknown, col?: Pick<ResultColumn, "type">): string {
  if (typeof value !== "number") return ""
  if (col?.type === "percent") return pf0.format(value)
  if (col?.type === "points") return `${nf.format(value * 100)} pts`
  return Math.abs(value) >= 10_000 ? cf.format(value) : nf.format(value)
}

export function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null
}

/** Les infobulles ECharts sont du HTML : les libellés viennent des données. */
function esc(text: unknown) {
  return String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

/** Couleur translucide (#RRGGBB → rgba). */
function alpha(hex: string, a: number) {
  const n = parseInt(hex.slice(1, 7), 16)
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`
}

/** Mélange vers la surface : teinte claire d'une même couleur (échelles séquentielles). */
function tint(hex: string, surface: string, part: number) {
  const a = parseInt(hex.slice(1, 7), 16)
  const b = parseInt(surface.slice(1, 7), 16)
  const mix = (s: number) => Math.round(((a >> s) & 255) * part + ((b >> s) & 255) * (1 - part))
  return `#${[16, 8, 0].map((s) => mix(s).toString(16).padStart(2, "0")).join("")}`
}

/** Sur fond sombre, les couleurs trop foncées sont éclaircies (même teinte). */
export function adaptPalette(colors: string[], theme: ChartTheme) {
  if (theme.surface === LIGHT_THEME.surface) return colors
  return colors.map((c) => {
    const n = parseInt(c.slice(1, 7), 16)
    const light = 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)
    return light < 90 ? tint(c, "#FFFFFF", 0.72) : c
  })
}

export function measuresOf(result: AnalysisResult) {
  const all = result.columns.filter((c) => c.role === "measure")
  const ab = all.filter((c) => c.compare === "a" || c.compare === "b")
  return ab.length ? ab : all.filter((c) => !c.compare)
}

const cut = (max: number) => (v: string) => (v.length > max ? `${v.slice(0, max - 1)}…` : v)

export type OptionInput = { result: AnalysisResult; chart: ChartType; colors: string[]; theme?: ChartTheme; unit?: string | null; format?: ValueFormat; animate?: boolean }

export function buildOption({ result, chart, colors, theme = LIGHT_THEME, unit, format, animate = true }: OptionInput) {
  const d = result.columns.filter((c) => c.role === "dimension")
  const m = measuresOf(result)
  // Une date non renseignée n'a pas de place sur un axe du temps.
  const time = d.find((c) => c.bucket)
  const dated = time && result.rows.length > 1 ? result.rows.filter((r) => r[time.key] !== "Non renseigné") : result.rows
  const rows = dated.slice(0, chart === "heatmap" ? 1000 : 400)
  const { ink, muted, grid: GRID, surface } = theme
  const col = m[0]
  const full = (v: unknown, c: ResultColumn | undefined = col) => formatValue(num(v), c, format, c?.type === "percent" ? null : unit)
  const short = (v: unknown, c: ResultColumn | undefined = col) => shortValue(num(v) ?? undefined, format === "pourcentage" ? { type: "percent" } : c)
  const name = (r: Row, i = 0) => String(d[i] ? r[d[i].key] ?? "—" : result.title ?? "")
  const value = (r: Row, i = 0) => (m[i] ? num(r[m[i].key]) : null)
  const small = { color: muted, fontSize: 11, fontFamily: theme.font }
  const strong = { color: ink, fontSize: 11, fontWeight: 500 as const, fontFamily: theme.font }

  const tooltip = {
    backgroundColor: surface,
    borderColor: GRID,
    borderWidth: 1,
    padding: [8, 12],
    textStyle: { color: ink, fontSize: 12, fontFamily: theme.font },
    extraCssText: "border-radius:8px;box-shadow:0 8px 24px -8px rgb(14 18 32 / .25);",
    confine: true,
  }
  const itemTip = (formatter: (p: { name: string; value: number; data: never; dataIndex: number; seriesName: string; percent: number }) => string) => ({ ...tooltip, trigger: "item" as const, formatter })
  const legend = { top: 0, left: 0, type: "scroll" as const, icon: "roundRect", itemWidth: 10, itemHeight: 10, itemGap: 14, textStyle: { ...small, fontSize: 12 }, formatter: cut(28) }
  const base = {
    color: colors,
    animation: animate,
    animationDuration: 350,
    textStyle: { fontFamily: theme.font },
    grid: { left: 4, right: 16, top: 16, bottom: 4, containLabel: true },
  }
  const valueAxis = (i = 0, extra: object = {}) => ({
    type: "value" as const,
    splitNumber: 4,
    splitLine: { lineStyle: { color: GRID } },
    axisLabel: { ...small, formatter: (v: number) => short(v, m[i]) },
    ...extra,
  })
  const categoryAxis = (data: string[], extra: object = {}) => ({
    type: "category" as const,
    data,
    axisLine: { lineStyle: { color: GRID } },
    axisTick: { show: false },
    axisLabel: { ...small, hideOverlap: true, formatter: cut(18) },
    ...extra,
  })
  const plain = { ...base, legend: undefined }
  /** Toutes les catégories restent lisibles : elles s'inclinent quand la place manque. */
  const readable = (list: string[], max = 16) =>
    list.length > 16 ? {} : { axisLabel: { ...small, interval: 0, formatter: cut(max), rotate: list.reduce((s, c) => s + Math.min(c.length, max) + 2, 0) > 56 ? 30 : 0 } }

  /** Parts triées ; au-delà du maximum, le reste est regroupé dans « Autres ». */
  const slices = (max: number) => {
    const all = rows.map((r) => ({ name: d.map((_, i) => name(r, i)).join(" · "), value: value(r) ?? 0 })).filter((x) => x.value > 0)
    const ordered = d[0]?.type === "range" || d[0]?.bucket ? all : [...all].sort((a, b) => b.value - a.value)
    if (ordered.length <= max) return ordered
    return [...ordered.slice(0, max - 1), { name: OTHERS, value: ordered.slice(max - 1).reduce((s, x) => s + x.value, 0) }]
  }
  const paint = <T extends { name: string }>(list: T[]) => list.map((x, i) => ({ ...x, itemStyle: { color: x.name === OTHERS ? NEUTRAL : colors[i % colors.length] } }))

  if (chart === "pie" || chart === "donut") {
    const data = paint(slices(MAX_SERIES))
    const total = data.reduce((s, x) => s + x.value, 0)
    return {
      ...plain,
      tooltip: itemTip((p) => `${esc(p.name)}<br/><b>${full(p.value)}</b> · ${pf.format(p.percent / 100)}`),
      title:
        chart === "donut" && col?.type !== "percent"
          ? { text: short(total), subtext: "Total", left: "center", top: "middle", itemGap: 2, textStyle: { color: ink, fontSize: 18, fontWeight: 600, fontFamily: theme.font }, subtextStyle: small }
          : undefined,
      series: [
        {
          type: "pie",
          radius: chart === "donut" ? ["50%", "74%"] : ["0%", "74%"],
          center: ["50%", "50%"],
          startAngle: 90,
          itemStyle: { borderColor: surface, borderWidth: 2, borderRadius: chart === "donut" ? 4 : 0 },
          label: { ...small, formatter: (p: { name: string; percent: number }) => `{n|${cut(20)(p.name)}}\n{p|${pf0.format(p.percent / 100)}}`, rich: { n: small, p: { ...strong, fontSize: 13, fontWeight: 600, lineHeight: 18 } } },
          labelLine: { length: 10, length2: 10, lineStyle: { color: GRID } },
          data,
        },
      ],
    }
  }

  if (chart === "gauge") {
    const v = rows[0] ? value(rows[0]) ?? 0 : 0
    const pct = col?.type === "percent" || format === "pourcentage"
    return {
      ...plain,
      series: [
        {
          type: "gauge",
          startAngle: 200,
          endAngle: -20,
          center: ["50%", "62%"],
          radius: "95%",
          min: 0,
          max: pct ? Math.max(1, v) : Math.max(1, Math.ceil(v * 1.25)),
          progress: { show: true, width: 12, roundCap: true, itemStyle: { color: colors[0] } },
          axisLine: { roundCap: true, lineStyle: { width: 12, color: [[1, GRID]] } },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: { show: false },
          pointer: { show: false },
          detail: { offsetCenter: [0, "-6%"], fontSize: 22, fontWeight: 600, color: ink, fontFamily: theme.font, formatter: () => (pct ? pf.format(v) : short(v)) },
          data: [{ value: v }],
        },
      ],
    }
  }

  if (chart === "boxplot" || chart === "stock") {
    const n = chart === "boxplot" ? 5 : 4
    return {
      ...plain,
      tooltip: itemTip((p) => [`<b>${esc(p.name)}</b>`, ...m.slice(0, n).map((c, i) => `${esc(c.label)} : ${full(value(rows[p.dataIndex], i), c)}`)].join("<br/>")),
      xAxis: categoryAxis(rows.map((r) => name(r)), readable(rows.map((r) => name(r)))),
      yAxis: valueAxis(0, { scale: true }),
      series: [
        chart === "boxplot"
          ? { type: "boxplot", boxWidth: [12, 44], itemStyle: { color: alpha(colors[0], 0.16), borderColor: colors[0], borderWidth: 1.5 }, data: rows.map((r) => [0, 1, 2, 3, 4].map((i) => value(r, i))) }
          : // Ordre d'Excel : ouverture, haut, bas, clôture. ECharts attend ouverture, clôture, bas, haut.
            { type: "candlestick", barMaxWidth: 16, itemStyle: { color: colors[1], borderColor: colors[1], color0: colors[3], borderColor0: colors[3] }, data: rows.map((r) => [value(r, 0), value(r, 3), value(r, 2), value(r, 1)]) },
      ],
    }
  }

  if (chart === "scatter" || chart === "bubble") {
    const title = (i: number) => ({ name: cut(40)(m[i].label), nameLocation: "middle", nameGap: i ? 46 : 28, nameTextStyle: small })
    const sizes = chart === "bubble" ? rows.map((r) => Math.abs(value(r, 2) ?? 0)) : []
    const top = Math.max(...sizes, 1)
    const named = rows.length <= 12
    return {
      ...plain,
      grid: { ...base.grid, bottom: 24, left: 24, right: 28, top: chart === "bubble" ? 32 : 20 },
      tooltip: itemTip((p) => {
        const r = rows[p.dataIndex]
        return [`<b>${esc(name(r))}</b>`, ...m.slice(0, 3).map((c, i) => `${esc(c.label)} : ${full(value(r, i), c)}`)].join("<br/>")
      }),
      xAxis: valueAxis(0, { ...title(0), scale: true, splitLine: { show: false }, axisLine: { show: true, lineStyle: { color: GRID } } }),
      yAxis: valueAxis(1, { ...title(1), scale: true }),
      series: [
        {
          type: "scatter",
          symbolSize: chart === "bubble" ? (_: unknown, p: { dataIndex: number }) => 8 + 38 * Math.sqrt(sizes[p.dataIndex] / top) : 11,
          itemStyle: { color: alpha(colors[0], chart === "bubble" ? 0.5 : 0.75), borderColor: surface, borderWidth: 1.5 },
          label: { show: named, position: "top", ...small, formatter: (p: { dataIndex: number }) => cut(16)(name(rows[p.dataIndex])) },
          labelLayout: { hideOverlap: true },
          data: rows.map((r) => [value(r, 0), value(r, 1)]),
        },
      ],
    }
  }

  if (chart === "combo") {
    const title = (i: number) => ({ name: cut(26)(m[i].label), nameTextStyle: { ...small, align: i ? "right" : "left" }, nameGap: 12 })
    return {
      ...base,
      legend,
      grid: { ...base.grid, top: 58 },
      tooltip: { ...tooltip, trigger: "axis", formatter: (ps: { dataIndex: number }[]) => [`<b>${esc(name(rows[ps[0].dataIndex]))}</b>`, ...m.slice(0, 2).map((c, i) => `${esc(c.label)} : ${full(value(rows[ps[0].dataIndex], i), c)}`)].join("<br/>") },
      xAxis: categoryAxis(rows.map((r) => name(r))),
      yAxis: [valueAxis(0, title(0)), valueAxis(1, { ...title(1), splitLine: { show: false } })],
      series: [
        { name: m[0].label, type: "bar", barMaxWidth: 28, itemStyle: { borderRadius: [4, 4, 0, 0] }, data: rows.map((r) => value(r)) },
        { name: m[1].label, type: "line", symbol: "circle", symbolSize: 7, yAxisIndex: 1, lineStyle: { width: 2.5 }, itemStyle: { color: colors[2], borderColor: surface, borderWidth: 1.5 }, data: rows.map((r) => value(r, 1)) },
      ],
    }
  }

  if (chart === "pareto") {
    const data = rows.map((r) => ({ name: name(r), value: value(r) ?? 0 })).sort((a, b) => b.value - a.value)
    const total = data.reduce((s, x) => s + x.value, 0) || 1
    const cumulated = data.map((_, i) => data.slice(0, i + 1).reduce((s, x) => s + x.value, 0) / total)
    const vital = Math.max(0, cumulated.findIndex((v) => v >= 0.8))
    return {
      ...plain,
      grid: { ...base.grid, top: 20 },
      tooltip: { ...tooltip, trigger: "axis", formatter: (ps: { dataIndex: number }[]) => `<b>${esc(data[ps[0].dataIndex].name)}</b><br/>${full(data[ps[0].dataIndex].value)}<br/>Cumul : ${pf.format(cumulated[ps[0].dataIndex])}` },
      xAxis: categoryAxis(data.map((x) => x.name), data.length > 7 ? { axisLabel: { ...small, rotate: 35, formatter: cut(14), interval: 0 } } : {}),
      yAxis: [valueAxis(), { type: "value", min: 0, max: 1, interval: 0.2, splitLine: { show: false }, axisLabel: { ...small, formatter: (v: number) => pf0.format(v) } }],
      series: [
        { name: col?.label, type: "bar", barMaxWidth: 40, itemStyle: { borderRadius: [4, 4, 0, 0] }, data: data.map((x, i) => ({ value: x.value, itemStyle: { color: i <= vital ? colors[0] : alpha(colors[0], 0.32) } })) },
        {
          name: "Cumul",
          type: "line",
          yAxisIndex: 1,
          symbol: "circle",
          symbolSize: 6,
          lineStyle: { width: 2, color: colors[2] },
          itemStyle: { color: colors[2], borderColor: surface, borderWidth: 1.5 },
          markLine: { silent: true, symbol: "none", lineStyle: { color: muted, type: "dashed", width: 1 }, label: { show: false }, data: [{ yAxis: 0.8 }] },
          data: cumulated,
        },
      ],
    }
  }

  if (chart === "sunburst" || chart === "treemap") {
    const nested = d.length >= 2
    const parents = [...new Set(rows.map((r) => name(r)))].map((p) => {
      const own = rows.filter((r) => name(r) === p && (value(r) ?? 0) > 0)
      return { name: p, value: own.reduce((s, r) => s + (value(r) ?? 0), 0), children: nested ? own.map((r) => ({ name: name(r, 1), value: value(r) ?? 0 })) : undefined }
    })
    const total = parents.reduce((s, x) => s + x.value, 0) || 1
    const sorted = parents.filter((x) => x.value > 0).sort((a, b) => b.value - a.value)
    // Une seule famille de couleur sans second niveau : la surface porte déjà la valeur.
    const data = sorted.map((x, i) => ({ ...x, itemStyle: { color: nested ? (i < colors.length ? colors[i] : NEUTRAL) : tint(colors[0], "#FFFFFF", Math.max(0.62, 1 - i * 0.05)) } }))
    const tip = (p: { name: string; value: number; treePathInfo?: { name: string }[] }) => `${(p.treePathInfo ?? []).slice(1).map((x) => esc(x.name)).join(" · ") || esc(p.name)}<br/><b>${full(p.value)}</b> · ${pf.format(p.value / total)}`
    return {
      ...plain,
      tooltip: { ...tooltip, trigger: "item", formatter: tip },
      series: [
        chart === "sunburst"
          ? {
              type: "sunburst", nodeClick: false, itemStyle: { borderColor: surface, borderWidth: 2 },
              levels: [
                {},
                { r0: "14%", r: "56%", label: { color: "#fff", fontSize: 11, rotate: 0, minAngle: 24, formatter: (p: { name: string }) => cut(12)(p.name) } },
                { r0: "57%", r: "74%", label: { position: "outside", ...small, minAngle: 9, formatter: (p: { name: string }) => cut(16)(p.name) }, itemStyle: { opacity: 0.75 } },
              ],
              data,
            }
          : {
              type: "treemap", left: 0, right: 0, top: 0, bottom: 0, roam: false, nodeClick: false, breadcrumb: { show: false },
              itemStyle: { gapWidth: 2, borderWidth: 0, borderColor: surface },
              label: { color: "#fff", fontSize: 12, lineHeight: 17, formatter: (p: { name: string; value: number }) => `${cut(22)(p.name)}\n${short(p.value)} · ${pf0.format(p.value / total)}` },
              upperLabel: nested ? { show: true, height: 22, color: "#fff", fontWeight: 600 } : undefined,
              levels: [{ itemStyle: { gapWidth: 3 } }, { itemStyle: { gapWidth: 1, borderWidth: nested ? 2 : 0 }, colorSaturation: nested ? [0.35, 0.6] : undefined }],
              data,
            },
      ],
    }
  }

  if (chart === "funnel") {
    const data = rows.map((r) => ({ name: name(r), value: value(r) ?? 0 })).filter((x) => x.value > 0).sort((a, b) => b.value - a.value).slice(0, 10)
    const top = data[0]?.value ?? 1
    return {
      ...plain,
      tooltip: itemTip((p) => `${esc(p.name)}<br/><b>${full(p.value)}</b> · ${pf.format(p.value / top)} du départ`),
      series: [
        {
          type: "funnel", left: "4%", right: "34%", top: 8, bottom: 8, minSize: "8%", gap: 3, sort: "descending",
          label: { position: "right", ...strong, fontSize: 12, formatter: (p: { name: string; value: number }) => `${cut(24)(p.name)}  ${short(p.value)} (${pf0.format(p.value / top)})` },
          labelLine: { length: 8, lineStyle: { color: GRID } },
          itemStyle: { borderWidth: 0 },
          data: data.map((x, i) => ({ ...x, itemStyle: { color: tint(colors[0], surface, 1 - (i * 0.6) / Math.max(1, data.length - 1)) } })),
        },
      ],
    }
  }

  if (chart === "heatmap") {
    const xs = [...new Set(rows.map((r) => name(r)))]
    const ys = [...new Set(rows.map((r) => name(r, 1)))].slice(0, 40)
    const data = rows.map((r) => [xs.indexOf(name(r)), ys.indexOf(name(r, 1)), value(r)] as [number, number, number | null]).filter((c) => c[1] >= 0 && c[2] !== null) as [number, number, number][]
    const all = data.map((c) => c[2])
    const lo = Math.min(...all, 0)
    const hi = Math.max(...all)
    const middle = lo + (hi - lo) * 0.55
    return {
      ...plain,
      grid: { ...base.grid, top: 4, right: 8 },
      tooltip: { ...tooltip, trigger: "item", formatter: (p: { data: { value: [number, number, number] } }) => `${esc(xs[p.data.value[0]])} · ${esc(ys[p.data.value[1]])}<br/><b>${full(p.data.value[2])}</b>` },
      xAxis: categoryAxis(xs, { axisLine: { show: false }, ...readable(xs) }),
      yAxis: categoryAxis(ys, { axisLine: { show: false }, inverse: true }),
      visualMap: { show: false, min: lo, max: hi || 1, inRange: { color: [tint(colors[0], surface, 0.08), tint(colors[0], surface, 0.45), colors[0]] } },
      series: [
        {
          type: "heatmap",
          itemStyle: { borderColor: surface, borderWidth: 2, borderRadius: 4 },
          data: data.map((c) => ({ value: c, label: { show: xs.length <= 12 && ys.length <= 14, fontSize: 11, color: c[2] > middle ? "#FFFFFF" : ink, formatter: () => short(c[2]) } })),
        },
      ],
    }
  }

  if (chart === "waterfall") {
    const steps = rows.map((r) => value(r) ?? 0)
    const sums = steps.map((_, i) => steps.slice(0, i + 1).reduce((a, b) => a + b, 0))
    const total = sums.at(-1) ?? 0
    const spans = [...steps.map((v, i) => ({ from: sums[i] - v, to: sums[i], v })), { from: 0, to: total, v: total }]
    // Barre invisible jusqu'au bas de chaque marche ; les passages sous zéro sont coupés en deux.
    const part = (f: (s: { from: number; to: number }) => number) => spans.map((s) => f({ from: Math.min(s.from, s.to), to: Math.max(s.from, s.to) }))
    const fills = spans.map((s, i) => (i === spans.length - 1 ? colors[0] : s.v >= 0 ? colors[1] : colors[3]))
    const visible = (f: (s: { from: number; to: number }) => number, labels: boolean) =>
      part(f).map((v, i) => ({ value: v, itemStyle: { color: fills[i], borderRadius: 3 }, label: { show: labels && spans.length <= 14 && spans[i].to > 0, position: "top", ...strong, formatter: () => `${i < spans.length - 1 && spans[i].v > 0 ? "+" : ""}${short(spans[i].v)}` } }))
    return {
      ...plain,
      grid: { ...base.grid, top: 24 },
      tooltip: itemTip((p) => `${esc(p.name)}<br/><b>${full(spans[p.dataIndex].v)}</b>`),
      xAxis: categoryAxis([...rows.map((r) => name(r)), "Total"], readable([...rows.map((r) => name(r)), "Total"])),
      yAxis: valueAxis(),
      series: [
        { type: "bar", stack: "s", silent: true, itemStyle: { color: "transparent" }, barMaxWidth: 44, data: part((s) => (s.from > 0 ? s.from : s.to < 0 ? s.to : 0)) },
        { type: "bar", stack: "s", barMaxWidth: 44, data: visible((s) => (s.to > 0 ? s.to - Math.max(s.from, 0) : 0), true) },
        { type: "bar", stack: "s", barMaxWidth: 44, data: visible((s) => (s.from < 0 ? s.from - Math.min(s.to, 0) : 0), false) },
      ],
    }
  }

  // ----------------------------------------------------------------- séries

  let categories: string[]
  let series: Series[]
  const addable = !["mean", "median", "min", "max", "ratio", "q1", "q3", "share"].includes(col?.agg ?? "")
  if (d.length >= 2) {
    // Deux regroupements : le premier en abscisse, le second en séries.
    categories = [...new Set(rows.map((r) => name(r)))]
    const cells = new Map(rows.map((r) => [`${name(r)}\u0000${name(r, 1)}`, value(r)]))
    const totals = new Map<string, number>()
    for (const r of rows) totals.set(name(r, 1), (totals.get(name(r, 1)) ?? 0) + Math.abs(value(r) ?? 0))
    const groups = [...totals.keys()].sort((a, b) => (totals.get(b) ?? 0) - (totals.get(a) ?? 0))
    const line = (g: string) => categories.map((c) => cells.get(`${c}\u0000${g}`) ?? null)
    const kept = groups.length > MAX_SERIES + 1 ? groups.slice(0, MAX_SERIES) : groups
    series = kept.map((g) => ({ name: g, data: line(g) }))
    if (kept.length < groups.length && addable) {
      const rest = groups.slice(kept.length).map(line)
      series.push({ name: OTHERS, data: categories.map((_, i) => rest.reduce<number | null>((s, l) => (l[i] === null ? s : (s ?? 0) + (l[i] ?? 0)), null)) })
    }
    // Barres triées par total quand l'abscisse n'a pas d'ordre naturel.
    if (!d[0].bucket && d[0].type !== "range" && addable) {
      const order = categories.map((_, i) => i).sort((a, b) => series.reduce((s, x) => s + (x.data[b] ?? 0) - (x.data[a] ?? 0), 0))
      categories = order.map((i) => categories[i])
      series = series.map((s) => ({ ...s, data: order.map((i) => s.data[i]) }))
    }
  } else {
    categories = rows.map((r) => name(r))
    series = m.map((c, i) => ({ name: c.compare === "a" ? "Période de référence" : c.compare === "b" ? "Période analysée" : c.label, data: rows.map((r) => value(r, i)) }))
  }
  const many = series.length > 1
  const colorOf = (i: number) => (series[i].name === OTHERS && many ? NEUTRAL : result.comparison && m[i]?.compare === "a" ? NEUTRAL : result.comparison ? colors[0] : colors[i % colors.length])

  if (chart === "radar") {
    const few = categories.slice(0, 12)
    const max = Math.max(...series.flatMap((s) => s.data.slice(0, 12).map((v) => v ?? 0)), 0) || 1
    return {
      ...base,
      legend: many ? legend : undefined,
      tooltip: { ...tooltip, trigger: "item", valueFormatter: (v: unknown) => full(v) },
      radar: { center: ["50%", many ? "56%" : "52%"], radius: "68%", indicator: few.map((n) => ({ name: cut(16)(n), max: max * 1.05 })), axisName: small, splitNumber: 4, splitArea: { show: false }, splitLine: { lineStyle: { color: GRID } }, axisLine: { lineStyle: { color: GRID } } },
      series: [{ type: "radar", symbolSize: 5, lineStyle: { width: 2 }, areaStyle: { opacity: 0.1 }, data: series.map((s) => ({ name: s.name, value: s.data.slice(0, 12).map((v) => v ?? 0) })) }],
    }
  }

  if (chart === "bump") {
    const kept = series.filter((s) => s.name !== OTHERS)
    const ranks = categories.map((_, i) => {
      const order = kept.map((s, k) => ({ k, v: s.data[i] })).filter((x) => x.v !== null).sort((a, b) => (b.v ?? 0) - (a.v ?? 0))
      return new Map(order.map((x, pos) => [x.k, pos + 1]))
    })
    return {
      ...plain,
      grid: { ...base.grid, right: 110 },
      tooltip: itemTip((p) => `<b>${esc(p.seriesName)}</b><br/>${esc(p.name)} : ${p.value}${p.value === 1 ? "er" : "e"} rang<br/>${full(kept.find((s) => s.name === p.seriesName)?.data[p.dataIndex])}`),
      xAxis: categoryAxis(categories, { axisLine: { show: false } }),
      yAxis: { type: "value", inverse: true, min: 1, max: Math.max(2, kept.length), interval: 1, splitLine: { show: false }, axisLabel: { ...small, formatter: (v: number) => String(v) } },
      series: kept.map((s, k) => ({ name: s.name, type: "line", smooth: 0.35, symbol: "circle", symbolSize: 10, lineStyle: { width: 3, color: colors[k] }, itemStyle: { color: colors[k], borderColor: surface, borderWidth: 2 }, endLabel: { show: true, ...strong, formatter: () => cut(14)(s.name) }, data: categories.map((_, i) => ranks[i].get(k) ?? null) })),
    }
  }

  if (chart === "pyramid") {
    const [left, right] = series
    const reach = Math.max(...[...left.data, ...right.data].map((v) => Math.abs(v ?? 0)), 1)
    const unit10 = 10 ** Math.floor(Math.log10(reach))
    const edge = [1, 2, 4, 5, 10].map((k) => k * unit10).find((v) => v >= reach) ?? reach
    return {
      ...base,
      legend,
      grid: { ...base.grid, top: 32 },
      tooltip: { ...tooltip, trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v: unknown) => full(Math.abs(num(v) ?? 0)) },
      xAxis: valueAxis(0, { min: -edge, max: edge, interval: edge / 2, axisLabel: { ...small, formatter: (v: number) => short(Math.abs(v)) } }),
      yAxis: categoryAxis(categories, { axisLabel: { ...small, formatter: cut(18) } }),
      series: [left, right].map((s, i) => ({ name: s.name, type: "bar", stack: "p", barCategoryGap: "18%", itemStyle: { color: colors[i], borderRadius: i ? [0, 4, 4, 0] : [4, 0, 0, 4] }, data: s.data.map((v) => (v === null ? null : i ? v : -v)) })),
    }
  }

  const horizontal = chart.startsWith("horizontal")
  const lines = ["line", "area", "stacked_area", "percent_area"].includes(chart)
  const percent = chart.includes("percent")
  const stacked = percent || chart === "stacked_area" || chart.includes("stacked")
  if (horizontal && categories.length > 25) {
    categories = categories.slice(0, 25)
    series = series.map((s) => ({ ...s, data: s.data.slice(0, 25) }))
  }
  const totals = categories.map((_, i) => series.reduce((s, x) => s + (x.data[i] ?? 0), 0))
  const raw = series
  if (percent) series = series.map((s) => ({ ...s, data: s.data.map((v, i) => (v === null || !totals[i] ? null : v / totals[i])) }))
  const n = categories.length
  const single = !many
  const barLabels = !lines && (single ? n <= (horizontal ? 25 : 14) : stacked ? n <= 10 && series.length <= 5 : n * series.length <= 12)
    const peak = Math.max(...totals.map(Math.abs), 1)

  const drawn = series.map((s, i) => {
    const color = colorOf(i)
    if (lines) {
      const values = s.data
      const last = values.reduce<number>((k, v, j) => (v === null ? k : j), -1)
      const filled = chart !== "line" || (single && addable)
      return {
        name: s.name,
        type: "line",
        stack: stacked ? "total" : undefined,
        smooth: 0.25,
        smoothMonotone: "x",
        symbol: "circle",
        symbolSize: 7,
        showSymbol: n <= 1,
        lineStyle: { width: stacked ? 1.5 : 2.5, color },
        itemStyle: { color, borderColor: surface, borderWidth: 2 },
        areaStyle: filled ? (stacked ? { color, opacity: 0.75 } : { color: { type: "linear", x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: alpha(color, single ? 0.22 : 0.1) }, { offset: 1, color: alpha(color, 0) }] } }) : undefined,
        emphasis: { focus: many ? "series" : "none" },
        endLabel: !stacked && last >= 0 ? { show: single || series.length <= 4, ...strong, formatter: () => (single ? short(values[last]) : cut(14)(s.name)) } : undefined,
        data: values,
      }
    }
    const lastStack = i === series.length - 1
    return {
      name: s.name,
      type: "bar",
      stack: stacked ? "total" : undefined,
      barMaxWidth: horizontal ? 22 : single ? 44 : stacked ? 60 : 26,
      barGap: "8%",
      barCategoryGap: chart === "histogram" ? "3%" : horizontal ? "30%" : undefined,
      itemStyle: { color, borderColor: stacked ? surface : undefined, borderWidth: stacked ? 1 : 0, borderRadius: stacked && !lastStack ? 0 : horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0] },
      emphasis: { focus: many ? "series" : "none" },
      label: barLabels
        ? {
            show: true,
            position: stacked ? "inside" : horizontal ? "right" : "top",
            ...strong,
            color: stacked ? "#FFFFFF" : ink,
            formatter: (p: { value: number | null; dataIndex: number }) => {
              if (p.value === null) return ""
              if (percent) return p.value >= 0.07 ? pf0.format(p.value) : ""
              return stacked && Math.abs(p.value) < peak * 0.08 ? "" : short(p.value)
            },
          }
        : undefined,
      labelLayout: barLabels ? { hideOverlap: true } : undefined,
      data: s.data,
    }
  })

  const amounts = percent ? valueAxis(0, { max: 1, interval: 0.25, axisLabel: { ...small, formatter: (v: number) => pf0.format(v) } }) : valueAxis(0, barLabels && single ? { splitLine: { lineStyle: { color: GRID, opacity: 0.6 } } } : {})
  const names = categoryAxis(categories, {
    boundaryGap: !lines,
    inverse: horizontal,
    axisLabel: lines ? { ...small, hideOverlap: true, alignMinLabel: "left", alignMaxLabel: "right" } : horizontal ? { ...small, interval: 0, color: ink, formatter: cut(24) } : (readable(categories).axisLabel ?? { ...small, hideOverlap: true, formatter: cut(16) }),
  })
  const ends = lines && !stacked && (single || series.length <= 4)
  return {
    ...base,
    legend: many ? legend : undefined,
    grid: { ...base.grid, top: many ? 36 : barLabels && !horizontal ? 24 : 16, right: horizontal && single ? 48 : ends ? (single ? 52 : 96) : 16 },
    tooltip: {
      ...tooltip,
      trigger: "axis",
      axisPointer: { type: lines ? "line" : "shadow", lineStyle: { color: muted, type: "dashed" }, shadowStyle: { color: alpha(NEUTRAL, 0.12) } },
      formatter: (ps: { dataIndex: number; seriesIndex: number; marker: string }[]) => {
        const i = ps[0].dataIndex
        const body = ps
          .filter((p) => raw[p.seriesIndex]?.data[i] !== null)
          .map((p) => `${p.marker}${many ? `${esc(raw[p.seriesIndex].name)} : ` : ""}<b>${full(raw[p.seriesIndex].data[i], d.length >= 2 ? col : m[p.seriesIndex])}</b>${percent ? ` · ${pf.format(series[p.seriesIndex].data[i] ?? 0)}` : ""}`)
        return [`<b>${esc(categories[i])}</b>`, ...body, ...(stacked && many ? [`Total : ${full(totals[i])}`] : [])].join("<br/>")
      },
    },
    xAxis: horizontal ? amounts : names,
    yAxis: horizontal ? names : amounts,
    series: drawn,
  }
}
