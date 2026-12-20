import "server-only"

import type { AnalysisResult } from "@/components/analysis/types"
import type { MissionKind, MissionStatus, MissionView, Quota, RecipeStep } from "@/components/assistant/types"
import { getPlanState } from "@/lib/limits"
import type { Json } from "@/lib/supabase/database.types"
import { createClient } from "@/lib/supabase/server"

/**
 * Assistant « mission » (section 9) : lecture des missions et des quotas côté serveur.
 * Les missions sont créées par l'utilisateur (RLS) puis complétées par le moteur.
 */

export const MISSION_COLUMNS = "id, project_id, question, status, answer_text, result_summary, created_at"

type MissionRow = {
  id: string
  project_id: string
  question: string
  status: string
  answer_text: string | null
  result_summary: Json | null
  created_at: string
}

function obj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v : null
}

export function toMissionView(row: MissionRow): MissionView {
  const s = obj(row.result_summary) ?? {}
  const clar = obj(s.clarification)
  const recipe = obj(s.recipe)
  const previous = obj(s.previous)
  const result = obj(s.result) as AnalysisResult | null
  const kind = (str(s.kind) as MissionKind | null) ?? null
  const status = row.status as MissionStatus
  return {
    id: row.id,
    projectId: row.project_id,
    question: row.question,
    status,
    createdAt: row.created_at,
    answer: status === "echoue" ? null : row.answer_text,
    kind,
    title: str(s.title),
    explanation: str(s.explanation),
    error: status === "echoue" ? (str(s.error) ?? row.answer_text ?? "La mission a échoué.") : null,
    datasetId: str(s.dataset_id),
    versionId: str(s.version_id),
    datasetName: str(s.dataset_name),
    previousId: str(previous?.mission_id),
    result: result && Array.isArray(result.rows) && Array.isArray(result.columns) ? result : null,
    clarification:
      clar && typeof clar.question === "string" && Array.isArray(clar.choices)
        ? {
            question: clar.question,
            choices: clar.choices.filter((c): c is string => typeof c === "string"),
          }
        : null,
    recipe:
      recipe && Array.isArray(recipe.steps)
        ? {
            steps: recipe.steps as RecipeStep[],
            rejected: Array.isArray(recipe.rejected) ? recipe.rejected.filter((r): r is string => typeof r === "string") : [],
          }
        : null,
  }
}

/** Historique des missions d'un projet (du plus ancien au plus récent, pour le fil de conversation). */
export async function loadProjectMissions(organizationId: string, projectId: string, limit = 40): Promise<MissionView[]> {
  const supabase = await createClient()
  const { data } = await supabase
    .from("missions")
    .select(MISSION_COLUMNS)
    .eq("organization_id", organizationId)
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(limit)
  return (data ?? []).map(toMissionView).reverse()
}

export async function loadMission(organizationId: string, missionId: string): Promise<MissionView | null> {
  const supabase = await createClient()
  const { data } = await supabase.from("missions").select(MISSION_COLUMNS).eq("id", missionId).eq("organization_id", organizationId).maybeSingle()
  return data ? toMissionView(data) : null
}

/** Questions IA consommées ce mois-ci et limite de la formule. */
export async function getAiQuota(organizationId: string): Promise<Quota> {
  const state = await getPlanState(organizationId)
  const limit = state.limits.ai_questions_per_month
  return {
    used: state.usage.ai_questions,
    limit: typeof limit === "number" ? limit : null,
  }
}
