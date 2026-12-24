import { z } from "zod"

import { ALL_CHART_TYPES, CHART_CATALOG, isChartType } from "@/components/analysis/chart-catalog"
import type { ChartType } from "@/components/analysis/types"

/**
 * Éditeur guidé d'indicateurs (section 7.3) : la « spécification » saisie sans code
 * est convertie en plan d'analyse structuré (format AnalysisPlan du moteur).
 * Partagé navigateur / serveur : le serveur reconstruit toujours le plan lui-même.
 */

export type ColumnMeta = {
  name: string
  detected_type: string | null
  semantic_role: string | null
  distinct?: number | null
}

export const DATE_ROLES = new Set(["date", "date_embauche", "date_sortie", "date_naissance"])
const NUMERIC_TYPES = new Set(["entier", "decimal"])
const NUMERIC_ROLES = new Set(["montant", "quantite", "prix_unitaire", "salaire", "cible", "realise", "pourcentage", "age"])

export function isDateColumn(c: ColumnMeta) {
  return c.detected_type === "date" || DATE_ROLES.has(c.semantic_role ?? "")
}
export function isNumericColumn(c: ColumnMeta) {
  return NUMERIC_TYPES.has(c.detected_type ?? "") || NUMERIC_ROLES.has(c.semantic_role ?? "")
}
/** Colonnes catégorielles utilisables en filtre global ou en désagrégation. */
export function isCategoryColumn(c: ColumnMeta) {
  if (isDateColumn(c) || c.detected_type === "vide") return false
  if (["identifiant", "telephone", "email", "nom_personne", "texte_libre", "latitude", "longitude"].includes(c.semantic_role ?? "")) return false
  if (isNumericColumn(c) && !["categorie", "statut", "sexe"].includes(c.semantic_role ?? "")) return false
  return c.distinct == null || c.distinct <= 200
}

export const MEASURES = [
  { value: "sum", label: "Somme", hint: "Total d'une colonne numérique (ex. chiffre d'affaires)." },
  { value: "mean", label: "Moyenne", hint: "Valeur moyenne d'une colonne numérique." },
  { value: "count", label: "Compte", hint: "Nombre de lignes (ex. nombre de ventes)." },
  { value: "count_distinct", label: "Compte distinct", hint: "Nombre de valeurs différentes (ex. clients uniques)." },
  { value: "share", label: "Pourcentage", hint: "Part des lignes qui respectent une condition (ex. % de femmes)." },
  { value: "ratio", label: "Ratio entre deux mesures", hint: "Mesure A divisée par mesure B (ex. réalisé / cible)." },
] as const
export type MeasureKind = (typeof MEASURES)[number]["value"]

export const CONDITION_OPS = [
  { value: "eq", label: "est égal à" },
  { value: "neq", label: "est différent de" },
  { value: "gt", label: "est supérieur à" },
  { value: "gte", label: "est supérieur ou égal à" },
  { value: "lt", label: "est inférieur à" },
  { value: "lte", label: "est inférieur ou égal à" },
  { value: "contains", label: "contient" },
  { value: "not_empty", label: "est renseigné" },
  { value: "is_empty", label: "est vide" },
] as const
export type ConditionOp = (typeof CONDITION_OPS)[number]["value"]
export const NO_VALUE_OPS = new Set<ConditionOp>(["not_empty", "is_empty"])

export const PART_AGGS = [
  { value: "sum", label: "Somme de" },
  { value: "count", label: "Nombre de lignes" },
  { value: "count_distinct", label: "Nombre de valeurs différentes de" },
  { value: "mean", label: "Moyenne de" },
] as const

export const BUCKETS = [
  { value: "month", label: "Par mois" },
  { value: "quarter", label: "Par trimestre" },
  { value: "semester", label: "Par semestre" },
  { value: "year", label: "Par année" },
  { value: "week", label: "Par semaine" },
  { value: "day", label: "Par jour" },
] as const

export const RELATIVE_PERIODS = [
  { value: "this_month", label: "Dernier mois des données" },
  { value: "this_quarter", label: "Dernier trimestre des données" },
  { value: "this_semester", label: "Dernier semestre des données" },
  { value: "this_year", label: "Dernière année des données" },
  { value: "last_30_days", label: "30 derniers jours" },
  { value: "last_90_days", label: "90 derniers jours" },
  { value: "last_12_months", label: "12 derniers mois" },
  { value: "last_month", label: "Mois précédent" },
  { value: "last_quarter", label: "Trimestre précédent" },
  { value: "last_year", label: "Année précédente" },
] as const
export type RelativePeriod = (typeof RELATIVE_PERIODS)[number]["value"]

export const CHART_OPTIONS = CHART_CATALOG

const condition = z.object({
  column: z.string().min(1, "Choisissez une colonne.").max(200),
  op: z.enum(["eq", "neq", "gt", "gte", "lt", "lte", "contains", "not_empty", "is_empty"]),
  value: z.string().max(200).default(""),
})
const part = z.object({
  agg: z.enum(["sum", "count", "count_distinct", "mean"]),
  column: z.string().max(200).optional().nullable(),
  condition: condition.optional().nullable(),
})

export const specSchema = z.object({
  measure: z.enum(["sum", "mean", "count", "count_distinct", "share", "ratio"]),
  column: z.string().max(200).optional().nullable(),
  condition: condition.optional().nullable(),
  numerator: part.optional().nullable(),
  denominator: part.optional().nullable(),
  filter: condition.optional().nullable(),
  group_by: z.string().max(200).optional().nullable(),
  /** Second détail (séries d'un graphique, colonnes d'une carte de chaleur). */
  group_by2: z.string().max(200).optional().nullable(),
  /** Autres mesures : somme ou moyenne d'autres colonnes (barres et courbe, nuage de points, bulles, boursier). */
  column2: z.string().max(200).optional().nullable(),
  column3: z.string().max(200).optional().nullable(),
  column4: z.string().max(200).optional().nullable(),
  group_bucket: z.enum(["day", "week", "month", "quarter", "semester", "year"]).optional().nullable(),
  period_column: z.string().max(200).optional().nullable(),
  period_relative: z
    .enum(["this_month", "this_quarter", "this_semester", "this_year", "last_30_days", "last_90_days", "last_12_months", "last_month", "last_quarter", "last_year"])
    .optional()
    .nullable(),
  chart: z.enum(ALL_CHART_TYPES as [ChartType, ...ChartType[]]).optional().nullable(),
})
export type IndicatorSpec = z.infer<typeof specSchema>
export type Condition = z.infer<typeof condition>

export function emptySpec(): IndicatorSpec {
  return { measure: "sum", column: null, condition: null, numerator: null, denominator: null, filter: null, group_by: null, group_bucket: null, period_column: null, period_relative: null, chart: null }
}

function toFilter(c: Condition, columns: ColumnMeta[]): Record<string, unknown> {
  if (NO_VALUE_OPS.has(c.op)) return { column: c.column, op: c.op }
  const meta = columns.find((x) => x.name === c.column)
  const raw = c.value.trim()
  const asNumber = Number(raw.replace(",", ".").replace(/\s/g, ""))
  const numeric = meta ? isNumericColumn(meta) : false
  if (c.op === "contains") return { column: c.column, op: "contains", value: [raw] }
  if (["gt", "gte", "lt", "lte"].includes(c.op) && raw !== "" && Number.isFinite(asNumber) && !(meta && isDateColumn(meta))) {
    return { column: c.column, op: c.op, value: asNumber }
  }
  if (numeric && raw !== "" && Number.isFinite(asNumber)) return { column: c.column, op: c.op, value: asNumber }
  return { column: c.column, op: c.op, value: raw }
}

/** Valide la spécification ; renvoie un message français ou null. */
export function specError(spec: IndicatorSpec, columns: ColumnMeta[]): string | null {
  const has = (name?: string | null) => !!name && columns.some((c) => c.name === name)
  const condOk = (c?: Condition | null) => !!c && has(c.column) && (NO_VALUE_OPS.has(c.op) || c.value.trim() !== "")
  switch (spec.measure) {
    case "sum":
    case "mean":
      if (!has(spec.column)) return "Choisissez la colonne numérique à calculer."
      break
    case "count_distinct":
      if (!has(spec.column)) return "Choisissez la colonne dont compter les valeurs différentes."
      break
    case "share":
      if (!condOk(spec.condition)) return "Précisez la condition du pourcentage (colonne, opérateur et valeur)."
      break
    case "ratio":
      for (const [p, label] of [
        [spec.numerator, "A (numérateur)"],
        [spec.denominator, "B (dénominateur)"],
      ] as const) {
        if (!p) return `Définissez la mesure ${label}.`
        if (p.agg !== "count" && !has(p.column)) return `Choisissez la colonne de la mesure ${label}.`
        if (p.condition && p.condition.column && !condOk(p.condition)) return `Complétez la condition de la mesure ${label}.`
      }
      break
  }
  if (spec.filter && spec.filter.column && !condOk(spec.filter)) return "Complétez le filtre (colonne, opérateur et valeur)."
  if (spec.group_by && !has(spec.group_by)) return "La colonne de désagrégation n'existe pas dans ce jeu de données."
  if (spec.group_by2 && (!has(spec.group_by2) || spec.group_by2 === spec.group_by)) return "Choisissez une autre colonne pour le second détail."
  const chart = spec.chart === "auto" ? null : spec.chart
  const numericMeasure = spec.measure === "sum" || spec.measure === "mean"
  if (chart === "histogram") return numericMeasure && spec.column ? null : "L'histogramme montre comment se répartit une colonne : choisissez une somme ou une moyenne sur une colonne numérique."
  if (chart && !["kpi", "gauge", "table"].includes(chart) && !spec.group_by) return "Ce graphique demande une désagrégation : choisissez la catégorie ou la période à détailler."
  if (chart && NEEDS_TWO_GROUPS.has(chart) && !spec.group_by2) return "Ce graphique croise deux détails : choisissez le second détail."
  if (chart === "bump" && !columns.some((c) => c.name === spec.group_by && isDateColumn(c))) return "L'évolution du classement se lit dans le temps : choisissez une date comme premier détail."
  if (chart === "boxplot" && !numericMeasure) return "La boîte à moustaches demande une somme ou une moyenne sur une colonne numérique."
  const extra = extraColumns(chart)
  if (extra && !numericMeasure) return "Ce graphique compare plusieurs colonnes numériques : choisissez d'abord une somme ou une moyenne."
  if (extra && [spec.column2, spec.column3, spec.column4].slice(0, extra).some((c) => !has(c))) return `Ce graphique demande ${extra + 1} colonnes numériques : complétez les colonnes suivantes.`
  if (spec.period_relative && !has(spec.period_column)) return "Choisissez la colonne de dates de la période."
  return null
}

const NEEDS_TWO_GROUPS = new Set<ChartType>(["stacked_bar", "horizontal_stacked_bar", "percent_bar", "horizontal_percent_bar", "stacked_area", "percent_area", "heatmap", "pivot", "sunburst", "bump", "pyramid"])

/** Nombre de colonnes numériques à ajouter à la première. */
export function extraColumns(chart?: ChartType | null) {
  return chart === "scatter" || chart === "combo" ? 1 : chart === "bubble" ? 2 : chart === "stock" ? 3 : 0
}
export function needsTwoGroups(chart?: ChartType | null) {
  return Boolean(chart && NEEDS_TWO_GROUPS.has(chart))
}

const BOX_AGGS = [["min", "Minimum"], ["q1", "Premier quartile"], ["median", "Médiane"], ["q3", "Troisième quartile"], ["max", "Maximum"]] as const

/** Construit le plan d'analyse du moteur à partir de la spécification guidée. */
export function buildPlan(spec: IndicatorSpec, name: string, columns: ColumnMeta[]): Record<string, unknown> {
  if (spec.chart === "histogram" && spec.column) {
    const plan: Record<string, unknown> = { title: name.trim() || "Distribution", measures: [{ id: "valeur", agg: "count", label: "Nombre de lignes" }], dimensions: [{ column: spec.column, auto_bins: true }], filters: [{ column: spec.column, op: "not_empty" }], chart: "histogram" }
    if (spec.filter && spec.filter.column) (plan.filters as unknown[]).push(toFilter(spec.filter, columns))
    if (spec.period_column && spec.period_relative) plan.period = { column: spec.period_column, relative: spec.period_relative, anchor: "data" }
    return plan
  }
  const measures: Record<string, unknown>[] = []
  const label = name.trim() || "Indicateur"
  const partMeasure = (id: string, p: NonNullable<IndicatorSpec["numerator"]>) => {
    const m: Record<string, unknown> = { id, agg: p.agg, hidden: true }
    if (p.agg !== "count" && p.column) m.column = p.column
    if (p.condition && p.condition.column) m.where = [toFilter(p.condition, columns)]
    return m
  }
  if (spec.chart === "boxplot") {
    for (const [agg, text] of BOX_AGGS) measures.push({ id: agg === "median" ? "valeur" : agg, agg, column: spec.column, label: text })
  } else switch (spec.measure) {
    case "count":
      measures.push({ id: "valeur", agg: "count", label })
      break
    case "share": {
      const m: Record<string, unknown> = { id: "valeur", agg: "share", label, where: [toFilter(spec.condition!, columns)] }
      if (spec.column) m.column = spec.column
      measures.push(m)
      break
    }
    case "ratio":
      measures.push(partMeasure("mesure_a", spec.numerator!), partMeasure("mesure_b", spec.denominator!))
      measures.push({ id: "valeur", agg: "ratio", of: ["mesure_a", "mesure_b"], label })
      break
    default:
      measures.push({ id: "valeur", agg: spec.measure, column: spec.column, label })
  }
  const extra = [spec.column2, spec.column3, spec.column4].slice(0, extraColumns(spec.chart)).filter(Boolean)
  if (extra.length) {
    measures[0].label = spec.column
    extra.forEach((column, i) => measures.push({ id: `valeur${i + 2}`, agg: spec.measure, column, label: column }))
  }
  const plan: Record<string, unknown> = { title: label, measures }
  if (spec.filter && spec.filter.column) plan.filters = [toFilter(spec.filter, columns)]
  if (spec.group_by) {
    const meta = columns.find((c) => c.name === spec.group_by)
    const dim: Record<string, unknown> = { column: spec.group_by }
    if (meta && isDateColumn(meta)) dim.bucket = spec.group_bucket ?? "month"
    plan.dimensions = [dim]
    const second = columns.find((c) => c.name === spec.group_by2)
    if (second) (plan.dimensions as unknown[]).push(isDateColumn(second) ? { column: second.name, bucket: "month" } : { column: second.name })
    if (!dim.bucket) {
      plan.sort = [{ by: "valeur", direction: "desc" }]
      plan.limit = second ? 1000 : 50
    }
  }
  if (spec.period_column && spec.period_relative) plan.period = { column: spec.period_column, relative: spec.period_relative, anchor: "data" }
  const chart = spec.chart && spec.chart !== "auto" ? spec.chart : defaultChart(plan)
  // Sans choix explicite, le moteur décide du graphique au vu du résultat.
  if (chart !== "auto") plan.chart = chart
  return plan
}

/** Sans choix explicite : chiffre clé sans regroupement, sinon choix automatique du moteur. */
export function defaultChart(plan: Record<string, unknown>): ChartType {
  const dims = Array.isArray(plan.dimensions) ? plan.dimensions : []
  if (dims.length === 0 || plan.count_groups) return "kpi"
  return "auto"
}

const PLAIN_CHARTS = new Set<unknown>(["bar", "horizontal_bar", "stacked_bar", "map", "table"])

/** Graphique d'un tableau de bord généré : les choix neutres (barres…) sont laissés au moteur. */
export function smartChart(plan: Record<string, unknown>): ChartType {
  return !isScalarPlan(plan) && PLAIN_CHARTS.has(plan.chart) ? "auto" : chartForPlan(plan)
}

/** Indicateur scalaire (une seule valeur) : sans regroupement. */
export function isScalarPlan(plan: Record<string, unknown>) {
  const dims = Array.isArray(plan.dimensions) ? plan.dimensions : []
  return dims.length === 0 || Boolean(plan.count_groups)
}

export function chartForPlan(plan: Record<string, unknown>): ChartType {
  const c = plan.chart as ChartType | undefined
  if (isChartType(c)) return c
  return defaultChart(plan)
}
