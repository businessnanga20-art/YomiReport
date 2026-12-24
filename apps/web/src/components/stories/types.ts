import { formatValue } from "@/components/analysis/analysis-chart"
import type { AnalysisResult, ChartType, WidgetConfig } from "@/components/analysis/types"

/** Récit de données : jusqu'à 12 chapitres, chacun relié à un graphique calculé sur les données. */

export const MAX_CHAPTERS = 12

export type Chapter = {
  id: string
  title: string
  text: string
  /** Valeur mise en évidence dans le graphique (catégorie ou période). */
  highlight: string | null
  widget: { type: ChartType; config: WidgetConfig } | null
}

export type Story = { id: string; title: string; intro: string | null; chapters: Chapter[] }

export const TOKENS = [
  { token: "{valeur}", label: "Valeur (chiffre clé ou première ligne)" },
  { token: "{total}", label: "Total" },
  { token: "{premier}", label: "Premier du classement" },
  { token: "{valeur_premier}", label: "Sa valeur" },
  { token: "{dernier}", label: "Dernier du classement" },
  { token: "{valeur_dernier}", label: "Sa valeur" },
  { token: "{nombre}", label: "Nombre de lignes du graphique" },
] as const

/** Remplace les repères {valeur}, {premier}… par les chiffres du graphique : ils suivent les données. */
export function fillText(text: string, result: AnalysisResult | null): string {
  if (!text.includes("{")) return text
  const dim = result?.columns.find((c) => c.role === "dimension")
  const measures = result?.columns.filter((c) => c.role === "measure") ?? []
  const measure = measures.find((c) => c.compare === "b") ?? measures[0]
  const rows = (result?.rows ?? []).filter((r) => measure && typeof r[measure.key] === "number")
  const show = (row?: Record<string, unknown>) => (row && measure ? formatValue(row[measure.key], measure) : "—")
  const name = (row?: Record<string, unknown>) => (row && dim ? String(row[dim.key] ?? "—") : "—")
  const ranked = measure ? [...rows].sort((a, b) => (b[measure.key] as number) - (a[measure.key] as number)) : []
  const total = measure ? rows.reduce((sum, r) => sum + (r[measure.key] as number), 0) : null
  const values: Record<string, string> = {
    valeur: show(rows[0]),
    total: total === null ? "—" : formatValue(total, measure),
    premier: name(ranked[0]),
    valeur_premier: show(ranked[0]),
    dernier: name(ranked.at(-1)),
    valeur_dernier: show(ranked.at(-1)),
    nombre: String(rows.length),
  }
  return text.replace(/\{([a-z_]+)\}/g, (all, key: string) => values[key] ?? all)
}
