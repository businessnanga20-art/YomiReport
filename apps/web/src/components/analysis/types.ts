/**
 * Résultat d'un plan d'analyse renvoyé par le moteur (`POST /internal/analysis/run`,
 * `/analysis/compare`) — voir services/engine/app/analysis/executor.py (`run_plan`).
 * Partagé par les tableaux de bord, les rapports, l'assistant et les pages partagées.
 */

export type ChartType =
  /** Laisse le moteur choisir selon la question et le résultat (`result.chart`). */
  | "auto"
  | "kpi"
  | "bar"
  | "horizontal_bar"
  | "stacked_bar"
  | "line"
  | "area"
  | "pie"
  | "donut"
  | "table"
  | "pivot"
  | "gauge"
  | "map"
  | "boxplot"
  | "scatter"
  | "combo"
  | "radar"
  | "funnel"
  | "treemap"
  | "heatmap"
  | "waterfall"
  | "percent_bar"
  | "horizontal_stacked_bar"
  | "horizontal_percent_bar"
  | "stacked_area"
  | "percent_area"
  | "histogram"
  | "pareto"
  | "bubble"
  | "sunburst"
  | "bump"
  | "pyramid"
  | "stock"

export type ResultColumn = {
  key: string
  label: string
  role: "dimension" | "measure"
  /** dimension : period | range | text — mesure : integer | number | percent | points */
  type: string
  column?: string
  bucket?: string | null
  agg?: string
  /** Comparaison : "a", "b", "diff" ou "pct" ; `measure` = clé de la mesure d'origine. */
  compare?: "a" | "b" | "diff" | "pct"
  measure?: string
}

export type AnalysisResult = {
  title?: string | null
  columns: ResultColumn[]
  rows: Record<string, unknown>[]
  row_count: number
  truncated?: boolean
  rows_considered?: number
  chart: ChartType
  period?: { start?: string | null; end?: string | null; label?: string } | null
  periods?: { a?: Record<string, unknown>; b?: Record<string, unknown> } | null
  comparison?: string | null
  method?: string[] | string
  summary?: string | null
  warnings?: string[]
  plan: Record<string, unknown>
  source?: string
  code?: { python: string; sql: string }
}

/**
 * Élément de tableau de bord (table `dashboard_widgets`).
 * - `type` : type de graphique (ChartType).
 * - `config` : WidgetConfig ci-dessous.
 * - `position` : { x, y, w, h } sur une grille de 12 colonnes.
 */
export type WidgetConfig = {
  title: string
  /** Plan d'analyse (format AnalysisPlan du moteur). */
  plan: Record<string, unknown>
  /** Jeu de données source (sa version courante est utilisée au calcul). */
  dataset_id: string
  /** Indicateur d'origine éventuel (table `indicators`). */
  indicator_id?: string | null
  format?: "nombre" | "pourcentage" | "monnaie"
  unit?: string | null
  target?: number | null
}

export type WidgetPosition = { x: number; y: number; w: number; h: number }

/**
 * Élément de rapport ajouté depuis un tableau de bord ou l'assistant
 * (table `reports`, colonne `config.items`).
 */
export type ReportItem = {
  id: string
  title: string
  plan: Record<string, unknown>
  dataset_id: string
  chart?: ChartType
  /** Commentaire rédigé (IA ou utilisateur). */
  note?: string | null
}
