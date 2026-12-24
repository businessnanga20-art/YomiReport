import type { AnalysisResult, ChartType } from "./types"

/** Modèles de graphiques proposés partout (tableaux de bord, indicateurs, rapports, récits, outils). */
export type ChartInfo = { value: ChartType; label: string; group: string }

export const CHART_CATALOG: ChartInfo[] = [
  { value: "kpi", label: "Chiffre clé", group: "Chiffres" },
  { value: "gauge", label: "Jauge", group: "Chiffres" },
  { value: "bar", label: "Barres groupées", group: "Comparer" },
  { value: "horizontal_bar", label: "Barres horizontales", group: "Comparer" },
  { value: "stacked_bar", label: "Barres empilées", group: "Comparer" },
  { value: "horizontal_stacked_bar", label: "Barres horizontales empilées", group: "Comparer" },
  { value: "combo", label: "Barres et courbe", group: "Comparer" },
  { value: "radar", label: "Radar", group: "Comparer" },
  { value: "line", label: "Courbe", group: "Suivre dans le temps" },
  { value: "area", label: "Aire", group: "Suivre dans le temps" },
  { value: "stacked_area", label: "Aires empilées", group: "Suivre dans le temps" },
  { value: "percent_area", label: "Aires empilées 100 %", group: "Suivre dans le temps" },
  { value: "bump", label: "Évolution du classement", group: "Suivre dans le temps" },
  { value: "stock", label: "Boursier (ouverture, haut, bas, clôture)", group: "Suivre dans le temps" },
  { value: "pie", label: "Secteurs", group: "Montrer les parts" },
  { value: "donut", label: "Anneau", group: "Montrer les parts" },
  { value: "percent_bar", label: "Barres empilées 100 %", group: "Montrer les parts" },
  { value: "horizontal_percent_bar", label: "Barres horizontales 100 %", group: "Montrer les parts" },
  { value: "treemap", label: "Carte proportionnelle", group: "Montrer les parts" },
  { value: "sunburst", label: "Rayons de soleil", group: "Montrer les parts" },
  { value: "pareto", label: "Pareto (80 / 20)", group: "Expliquer" },
  { value: "waterfall", label: "Cascade", group: "Expliquer" },
  { value: "funnel", label: "Entonnoir", group: "Expliquer" },
  { value: "histogram", label: "Histogramme", group: "Voir la distribution" },
  { value: "boxplot", label: "Boîte à moustaches", group: "Voir la distribution" },
  { value: "pyramid", label: "Pyramide (deux groupes)", group: "Voir la distribution" },
  { value: "scatter", label: "Nuage de points", group: "Croiser" },
  { value: "bubble", label: "Bulles", group: "Croiser" },
  { value: "heatmap", label: "Carte de chaleur", group: "Croiser" },
  { value: "map", label: "Carte des pays", group: "Croiser" },
  { value: "table", label: "Tableau", group: "Tableaux" },
  { value: "pivot", label: "Tableau croisé", group: "Tableaux" },
]

const KNOWN = new Set<ChartType>(["auto", ...CHART_CATALOG.map((c) => c.value)])
export const ALL_CHART_TYPES = [...KNOWN]
export function isChartType(v: unknown): v is ChartType {
  return KNOWN.has(v as ChartType)
}

export function chartLabel(type: ChartType) {
  return type === "auto" ? "Automatique" : CHART_CATALOG.find((c) => c.value === type)?.label ?? "Graphique"
}

/** Le résultat contient-il ce qu'il faut pour ce graphique ? */
export function canDraw(result: AnalysisResult, type: ChartType): boolean {
  const d = result.columns.filter((c) => c.role === "dimension")
  const all = result.columns.filter((c) => c.role === "measure")
  const ab = all.filter((c) => c.compare === "a" || c.compare === "b")
  const m = ab.length ? ab : all.filter((c) => !c.compare)
  const n = result.rows.length
  const positive = () => result.rows.every((r) => m.every((c) => typeof r[c.key] !== "number" || (r[c.key] as number) >= 0))
  const series = d.length >= 2 || m.length >= 2
  switch (type) {
    case "auto":
    case "table":
      return true
    case "kpi":
    case "gauge":
      return d.length === 0 && m.length > 0
    case "pivot":
      return d.length >= 2
    case "stacked_bar":
    case "horizontal_stacked_bar":
      return d.length > 0 && series && !ab.length
    case "percent_bar":
    case "horizontal_percent_bar":
      return d.length > 0 && series && !ab.length && positive()
    case "stacked_area":
    case "percent_area":
      return d.length > 0 && series && !ab.length && n > 1 && positive()
    case "bump":
      return d.length >= 2 && Boolean(d[0].bucket)
    case "pie":
    case "donut":
    case "treemap":
    case "funnel":
      return d.length > 0 && !ab.length && positive()
    case "pareto":
      return d.length === 1 && !ab.length && positive()
    case "sunburst":
      return d.length >= 2 && positive()
    case "pyramid":
      return (d.length === 2 && new Set(result.rows.map((r) => r[d[1].key])).size >= 2) || (d.length === 1 && m.length === 2)
    case "heatmap":
      return d.length >= 2
    case "waterfall":
    case "histogram":
    case "map":
      return d.length === 1
    case "radar":
      return d.length > 0 && n >= 3
    case "boxplot":
      return d.length > 0 && m.length >= 5
    case "stock":
      return d.length > 0 && m.length >= 4
    case "scatter":
    case "combo":
      return d.length === 1 && m.length >= 2
    case "bubble":
      return d.length === 1 && m.length >= 3
    default:
      return d.length > 0
  }
}

/** Graphique réellement affiché : le choix de l'utilisateur s'il est possible, sinon celui du moteur. */
export function resolveChart(result: AnalysisResult, chosen?: ChartType | null): ChartType {
  if (chosen && chosen !== "auto" && canDraw(result, chosen)) return chosen
  const proposed = result.chart ?? "table"
  return proposed !== "auto" && canDraw(result, proposed) ? proposed : "table"
}

/** Options groupées pour un menu déroulant. */
export function chartGroups(options: ChartInfo[] = CHART_CATALOG) {
  return [...new Set(options.map((o) => o.group))].map((group) => ({ group, options: options.filter((o) => o.group === group) }))
}

/** Graphiques qui croisent deux regroupements : un tableau à plusieurs colonnes doit être déplié. */
export function needsLong(type: ChartType) {
  return type === "heatmap" || type === "sunburst" || type === "bump"
}
