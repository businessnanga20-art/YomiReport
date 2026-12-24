import { formatTarget, type IndicatorFormat } from "@/components/indicators/format"

/** Une alerte surveille un indicateur qui donne un seul chiffre, sans regroupement ni comparaison. */
export function canWatch(plan: Record<string, unknown>): boolean {
  const list = (v: unknown) => (Array.isArray(v) ? v : []) as { hidden?: boolean }[]
  return !list(plan.dimensions).length && !plan.count_groups && !plan.comparison && list(plan.measures).filter((m) => !m.hidden).length === 1
}

export const CONDITIONS = ["below", "above", "change_down", "change_up", "no_data"] as const
export type Condition = (typeof CONDITIONS)[number]
export const CONDITION_LABELS: Record<Condition, string> = {
  below: "La valeur passe en dessous d'un seuil",
  above: "La valeur dépasse un seuil",
  change_down: "La valeur baisse fortement",
  change_up: "La valeur augmente fortement",
  no_data: "Aucune donnée n'est reçue",
}

export const GRANULARITIES = ["day", "week", "month", "quarter"] as const
export type Granularity = (typeof GRANULARITIES)[number]
export const GRANULARITY_LABELS: Record<Granularity, string> = { day: "Chaque jour", week: "Chaque semaine", month: "Chaque mois", quarter: "Chaque trimestre" }

export type AlertState = "en_attente" | "normale" | "declenchee" | "sans_donnees" | "erreur"
export const STATE_LABELS: Record<AlertState, string> = {
  en_attente: "Pas encore contrôlée",
  normale: "Tout va bien",
  declenchee: "Déclenchée",
  sans_donnees: "Sans donnée",
  erreur: "À corriger",
}

export type AlertIndicator = { id: string; name: string; format: IndicatorFormat; unit: string | null; dateColumns: string[]; defaultDateColumn: string | null }

export type AlertRecord = {
  id: string
  name: string
  indicatorId: string
  condition: Condition
  threshold: number | null
  dateColumn: string | null
  granularity: Granularity | null
  active: boolean
  state: AlertState
  lastMessage: string | null
  lastCheckedAt: string | null
}

export type AlertPreview = {
  state: AlertState
  message: string
  fired_count: number
  series: { key: string; label: string; value: number | null; fired: boolean }[]
}

const nf = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 })

/** « En dessous de 50 GNF, chaque mois ». */
export function describeRule(a: Pick<AlertRecord, "condition" | "threshold" | "granularity">, indicator?: Pick<AlertIndicator, "format" | "unit">): string {
  const limit = formatTarget(a.threshold, indicator?.format, indicator?.unit)
  const rule = {
    below: `En dessous de ${limit}`,
    above: `Au-dessus de ${limit}`,
    change_down: `Baisse d'au moins ${nf.format(a.threshold ?? 0)} %`,
    change_up: `Hausse d'au moins ${nf.format(a.threshold ?? 0)} %`,
    no_data: "Aucune donnée reçue",
  }[a.condition]
  return a.granularity ? `${rule} · ${GRANULARITY_LABELS[a.granularity].toLowerCase()}` : `${rule} · toutes les données`
}
