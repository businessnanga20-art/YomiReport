import type { ReportItem } from "@/components/analysis/types"

/** Types partagés navigateur / serveur des rapports (table `reports`, colonne `config`). */

export type ReportKind = "pdf" | "excel" | "presentation" | "audit"

export const REPORT_KINDS = ["pdf", "excel", "presentation", "audit"] as const satisfies readonly ReportKind[]

export const REPORT_KIND_LABELS: Record<ReportKind, string> = {
  pdf: "PDF",
  excel: "Excel",
  presentation: "PowerPoint",
  audit: "Audit (PDF)",
}

export const REPORT_KIND_HINTS: Record<ReportKind, string> = {
  pdf: "Rapport mis en page pour un directeur ou un bailleur : indicateurs, graphiques, commentaires, qualité.",
  excel: "Classeur structuré : synthèse, feuilles d'indicateurs avec graphiques, données propres, dictionnaire.",
  presentation: "Diapositives prêtes à présenter : graphiques modifiables dans PowerPoint et notes pour l'orateur.",
  audit: "Rapport dédié à la qualité : score, anomalies, corrections appliquées, étapes restantes.",
}

export type ReportPeriod = {
  column: string
  start?: string | null
  end?: string | null
  relative?: string | null
}

export type ReportCommentary = {
  summary?: string
  /** Une ligne par point. */
  strengths?: string
  attention?: string
  source?: "ia" | "automatique" | "utilisateur"
}

export type ReportHistoryEntry = {
  path: string
  generated_at: string
  period_label?: string | null
  dataset_name?: string | null
  dataset_id?: string | null
  size?: number
}

export type ReportConfig = {
  dataset_id?: string | null
  period?: ReportPeriod | null
  compare_previous?: boolean
  indicator_ids?: string[]
  dashboard_id?: string | null
  /** Éléments ajoutés depuis un tableau de bord ou l'assistant (« Ajouter au rapport »). */
  items?: ReportItem[]
  subtitle?: string | null
  commentary?: ReportCommentary | null
  include_quality?: boolean
  include_dictionary?: boolean
  include_data?: boolean
  history?: ReportHistoryEntry[]
}

export type ReportSummary = {
  id: string
  name: string
  type: ReportKind
  template: boolean
  config: ReportConfig
  lastFilePath: string | null
  generatedAt: string | null
  updatedAt: string
  projectId: string
}

export type DatasetOption = {
  id: string
  name: string
  /** Colonnes de dates de la version courante (période du rapport). */
  dateColumns: string[]
}

export type NamedOption = { id: string; name: string }

export const RELATIVE_PERIODS: { value: string; label: string }[] = [
  { value: "last_month", label: "Mois dernier" },
  { value: "this_month", label: "Mois en cours" },
  { value: "last_quarter", label: "Trimestre dernier" },
  { value: "this_quarter", label: "Trimestre en cours" },
  { value: "last_semester", label: "Semestre dernier" },
  { value: "this_semester", label: "Semestre en cours" },
  { value: "last_year", label: "Année dernière" },
  { value: "this_year", label: "Année en cours" },
  { value: "last_30_days", label: "30 derniers jours" },
  { value: "last_90_days", label: "90 derniers jours" },
  { value: "last_12_months", label: "12 derniers mois" },
]

export function periodLabel(period: ReportPeriod | null | undefined): string {
  if (!period?.column) return "Toutes les dates"
  if (period.relative) {
    return RELATIVE_PERIODS.find((p) => p.value === period.relative)?.label ?? period.relative
  }
  const fmt = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })
  if (period.start && period.end) return `Du ${fmt(period.start)} au ${fmt(period.end)}`
  if (period.start) return `À partir du ${fmt(period.start)}`
  if (period.end) return `Jusqu'au ${fmt(period.end)}`
  return "Toutes les dates"
}

export function fileExtension(kind: ReportKind): "pdf" | "xlsx" | "pptx" {
  return kind === "excel" ? "xlsx" : kind === "presentation" ? "pptx" : "pdf"
}
