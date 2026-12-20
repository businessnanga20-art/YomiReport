import type { AnalysisResult } from "@/components/analysis/types"

/**
 * Mission de l'assistant telle qu'affichée (ligne `missions` + `result_summary` du moteur,
 * voir services/engine/app/ai/assistant.py).
 */
export type MissionStatus = "en_attente" | "en_cours" | "precision_requise" | "termine" | "echoue"
export type MissionKind = "analysis" | "clarification" | "cleaning"

export type RecipeStep = {
  step: { op: string; params: Record<string, unknown> }
  description: string
  safe: boolean
}

export type MissionView = {
  id: string
  projectId: string
  question: string
  status: MissionStatus
  createdAt: string
  answer: string | null
  kind: MissionKind | null
  title: string | null
  explanation: string | null
  error: string | null
  datasetId: string | null
  versionId: string | null
  datasetName: string | null
  previousId: string | null
  result: AnalysisResult | null
  clarification: { question: string; choices: string[] } | null
  recipe: { steps: RecipeStep[]; rejected: string[] } | null
}

export type DatasetOption = {
  id: string
  name: string
  versionId: string | null
  rowCount: number | null
}
export type TargetOption = { id: string; name: string }

export type Quota = { used: number; limit: number | null }

/** Exemples de la section 9.1 du cahier des charges. */
export const EXAMPLES = [
  "Quel est le chiffre d'affaires par région au T3, comparé au T2 ?",
  "Prépare ce fichier pour l'analyse",
  "Fais-moi le rapport mensuel des effectifs",
  "Quels produits ont baissé de plus de 10 % ?",
  "Combien de femmes de 15 à 49 ans ont été touchées par district ?",
]
