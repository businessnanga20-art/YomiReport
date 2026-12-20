"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import type { ChartType, ReportItem, WidgetConfig, WidgetPosition } from "@/components/analysis/types"
import type { MissionView, Quota } from "@/components/assistant/types"
import { type ActionResult, fail, translateError } from "@/lib/action-result"
import { getAiQuota, loadMission } from "@/lib/assistant"
import { requireOrg } from "@/lib/auth"
import { EngineError, engineFetch } from "@/lib/engine"
import { checkLimit, checkWritable, incrementUsage } from "@/lib/limits"
import { createAdminClient } from "@/lib/supabase/admin"
import type { Json } from "@/lib/supabase/database.types"
import { createClient } from "@/lib/supabase/server"
import { applyStepsAction } from "../quality-actions"

const uuid = z.string().uuid()
const nameSchema = z.string().trim().min(1, "Donnez un nom.").max(200, "Nom trop long (200 caractères maximum).")

function message(e: unknown): string {
  if (e instanceof EngineError) return e.message
  if (e instanceof Error && /[éèàçù]|\.$/.test(e.message)) return e.message
  return translateError(e instanceof Error ? e.message : null)
}

/** Analyste ou administrateur, projet de l'organisation courante. */
async function projectContext(projectId: string, { write = false }: { write?: boolean } = {}) {
  if (!uuid.safeParse(projectId).success) throw new Error("Projet introuvable.")
  const ctx = await requireOrg()
  if (ctx.role === "viewer") throw new Error("L'assistant est réservé aux analystes et administrateurs.")
  const supabase = await createClient()
  const { data: project } = await supabase
    .from("projects")
    .select("id, name, domain, archived")
    .eq("id", projectId)
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  if (!project) throw new Error("Projet introuvable.")
  if (write) {
    const writable = await checkWritable(ctx.org.id)
    if (!writable.ok) throw new Error(writable.message)
    if (project.archived) throw new Error("Ce projet est archivé : restaurez-le pour le modifier.")
  }
  return { ...ctx, supabase, project }
}

type EngineOutcome = { status: string; ai_calls: number }

const askSchema = z.object({
  datasetId: uuid,
  question: z.string().trim().min(2, "Posez une question ou décrivez une mission.").max(2000, "Question trop longue (2 000 caractères maximum)."),
  previousMissionId: uuid.nullable().optional(),
})

/**
 * Pose une question à l'assistant. Vérifie le quota, crée la mission, appelle le moteur
 * (traitement synchrone, moins d'une minute en général) puis renvoie la mission complétée.
 */
export async function askAssistantAction(
  projectId: string,
  input: unknown
): Promise<ActionResult<{ mission: MissionView; quota: Quota; warning?: string }>> {
  const parsed = askSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Question invalide.")
  let missionId: string | null = null
  let orgId: string | null = null
  try {
    const { org, user, supabase, project } = await projectContext(projectId)
    orgId = org.id
    let datasetId = parsed.data.datasetId
    let previous: {
      mission_id: string
      question: string
      clarification: string
    } | null = null

    if (parsed.data.previousMissionId) {
      const { data: parent } = await supabase
        .from("missions")
        .select("id, question, status, result_summary, project_id")
        .eq("id", parsed.data.previousMissionId)
        .eq("organization_id", org.id)
        .maybeSingle()
      const summary = (parent?.result_summary ?? {}) as Record<string, unknown>
      const clar = (summary.clarification ?? null) as {
        question?: string
      } | null
      if (!parent || parent.project_id !== projectId || parent.status !== "precision_requise" || !clar?.question) {
        return fail("Cette question de précision n'est plus disponible : posez à nouveau votre question.")
      }
      previous = {
        mission_id: parent.id,
        question: parent.question,
        clarification: clar.question,
      }
      if (typeof summary.dataset_id === "string" && uuid.safeParse(summary.dataset_id).success) datasetId = summary.dataset_id
    }

    const { data: dataset } = await supabase
      .from("datasets")
      .select("id, name, domain, project_id, current_version_id")
      .eq("id", datasetId)
      .eq("organization_id", org.id)
      .maybeSingle()
    if (!dataset || dataset.project_id !== projectId) return fail("Jeu de données introuvable dans ce projet.")
    if (!dataset.current_version_id) return fail("Ce jeu de données n'a pas encore de version exploitable : attendez la fin de l'import.")
    const { data: version } = await supabase
      .from("dataset_versions")
      .select("id, storage_path")
      .eq("id", dataset.current_version_id)
      .eq("organization_id", org.id)
      .maybeSingle()
    if (!version?.storage_path) return fail("La version courante du jeu de données est introuvable.")

    const limit = await checkLimit(org.id, "ai_questions")
    if (!limit.ok) return fail(limit.message)

    const { data: created, error } = await supabase
      .from("missions")
      .insert({
        organization_id: org.id,
        project_id: projectId,
        user_id: user.id,
        question: parsed.data.question,
        status: "en_attente",
        result_summary: {
          dataset_id: dataset.id,
          version_id: version.id,
          dataset_name: dataset.name,
          previous,
        } as unknown as NonNullable<Json>,
      })
      .select("id")
      .single()
    if (error || !created) return fail(translateError(error?.message))
    missionId = created.id

    let outcome: EngineOutcome | null = null
    try {
      outcome = await engineFetch<EngineOutcome>(
        "/assistant/mission",
        {
          organization_id: org.id,
          user_id: user.id,
          mission_id: created.id,
          dataset_id: dataset.id,
          version_id: version.id,
          storage_path: version.storage_path,
          question: parsed.data.question,
          dataset_name: dataset.name,
          domain: dataset.domain ?? project.domain ?? null,
          previous,
        },
        { timeoutMs: 280_000 }
      )
    } catch (e) {
      await markFailed(org.id, created.id, message(e))
    }

    // Une question n'est décomptée que si l'IA a réellement été sollicitée.
    if (outcome && outcome.ai_calls > 0) await incrementUsage(org.id, { ai_questions: 1 })
    await supabase.rpc("log_activity", {
      org_id: org.id,
      action_name: "assistant.mission",
      entity_name: "missions",
      target_id: created.id,
      extra: { status: outcome?.status ?? "echoue" },
    })

    const [mission, quota] = await Promise.all([loadMission(org.id, created.id), getAiQuota(org.id)])
    if (!mission) return fail("La mission a été enregistrée mais n'a pas pu être relue. Rechargez la page.")
    revalidatePath("/assistant")
    return { ok: true, data: { mission, quota, warning: limit.warning } }
  } catch (e) {
    if (missionId && orgId) await markFailed(orgId, missionId, message(e))
    return fail(message(e))
  }
}

/** Le moteur n'a pas pu terminer : la mission passe « échouée » (écriture technique). */
async function markFailed(orgId: string, missionId: string, text: string) {
  try {
    const admin = createAdminClient()
    await admin
      .from("missions")
      .update({ status: "echoue", answer_text: text })
      .eq("id", missionId)
      .eq("organization_id", orgId)
      .in("status", ["en_attente", "en_cours"])
  } catch {
    /* journalisé côté moteur */
  }
}

export async function deleteMissionAction(projectId: string, missionId: string): Promise<ActionResult> {
  if (!uuid.safeParse(missionId).success) return fail("Mission introuvable.")
  try {
    const { org, supabase } = await projectContext(projectId)
    const { error } = await supabase.from("missions").delete().eq("id", missionId).eq("project_id", projectId).eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    revalidatePath("/assistant")
    return { ok: true }
  } catch (e) {
    return fail(message(e))
  }
}

// ---------------------------------------------------------------------------
// Réutilisation d'une réponse : tableau de bord, rapport
// ---------------------------------------------------------------------------

async function analysisMission(projectId: string, missionId: string) {
  if (!uuid.safeParse(missionId).success) throw new Error("Mission introuvable.")
  const ctx = await projectContext(projectId, { write: true })
  const { data } = await ctx.supabase
    .from("missions")
    .select("id, plan, result_summary, answer_text, status")
    .eq("id", missionId)
    .eq("project_id", projectId)
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  const summary = (data?.result_summary ?? {}) as Record<string, unknown>
  const plan = data?.plan as Record<string, unknown> | null
  const datasetId = typeof summary.dataset_id === "string" ? summary.dataset_id : null
  if (!data || data.status !== "termine" || summary.kind !== "analysis" || !plan || !Array.isArray(plan.measures) || !datasetId) {
    throw new Error("Seule une analyse terminée peut être réutilisée.")
  }
  const result = (summary.result ?? {}) as {
    chart?: ChartType
    title?: string | null
  }
  return {
    ...ctx,
    mission: data,
    plan,
    datasetId,
    chart: result.chart ?? "table",
    answer: data.answer_text,
  }
}

const targetSchema = z.object({
  targetId: uuid.nullable().optional(),
  newName: z.string().trim().max(200, "Nom trop long (200 caractères maximum).").optional(),
  title: nameSchema,
})

export async function addMissionToDashboardAction(
  projectId: string,
  missionId: string,
  input: unknown
): Promise<ActionResult<{ dashboardId: string; dashboardName: string }>> {
  const parsed = targetSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Requête invalide.")
  try {
    const { org, supabase, plan, datasetId, chart } = await analysisMission(projectId, missionId)
    let dashboard: { id: string; name: string } | null = null
    if (parsed.data.targetId) {
      const { data } = await supabase
        .from("dashboards")
        .select("id, name")
        .eq("id", parsed.data.targetId)
        .eq("project_id", projectId)
        .eq("organization_id", org.id)
        .maybeSingle()
      dashboard = data
      if (!dashboard) return fail("Tableau de bord introuvable.")
    } else {
      const name = nameSchema.safeParse(parsed.data.newName ?? "")
      if (!name.success) return fail("Donnez un nom au nouveau tableau de bord.")
      const { data, error } = await supabase
        .from("dashboards")
        .insert({
          organization_id: org.id,
          project_id: projectId,
          name: name.data,
        })
        .select("id, name")
        .single()
      if (error || !data) return fail(translateError(error?.message))
      dashboard = data
    }

    const { data: widgets } = await supabase
      .from("dashboard_widgets")
      .select("position")
      .eq("dashboard_id", dashboard.id)
      .eq("organization_id", org.id)
    const bottom = (widgets ?? []).reduce((max, w) => {
      const p = (w.position ?? {}) as Partial<WidgetPosition>
      return Math.max(max, (Number(p.y) || 0) + (Number(p.h) || 0))
    }, 0)
    const position: WidgetPosition = chart === "kpi" ? { x: 0, y: bottom, w: 3, h: 2 } : { x: 0, y: bottom, w: 6, h: 4 }
    const config: WidgetConfig = {
      title: parsed.data.title,
      plan,
      dataset_id: datasetId,
      indicator_id: null,
    }
    const { error } = await supabase.from("dashboard_widgets").insert({
      organization_id: org.id,
      dashboard_id: dashboard.id,
      type: chart,
      config: config as unknown as NonNullable<Json>,
      position: position as unknown as NonNullable<Json>,
    })
    if (error) return fail(translateError(error.message))
    await supabase.rpc("log_activity", {
      org_id: org.id,
      action_name: "assistant.added_to_dashboard",
      entity_name: "dashboards",
      target_id: dashboard.id,
      extra: { mission_id: missionId },
    })
    revalidatePath(`/projets/${projectId}`, "layout")
    return {
      ok: true,
      data: { dashboardId: dashboard.id, dashboardName: dashboard.name },
      message: `Ajouté au tableau de bord « ${dashboard.name} ».`,
    }
  } catch (e) {
    return fail(message(e))
  }
}

export async function addMissionToReportAction(
  projectId: string,
  missionId: string,
  input: unknown
): Promise<ActionResult<{ reportId: string; reportName: string }>> {
  const parsed = targetSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Requête invalide.")
  try {
    const { org, supabase, plan, datasetId, chart, answer } = await analysisMission(projectId, missionId)
    const item: ReportItem = {
      id: crypto.randomUUID(),
      title: parsed.data.title,
      plan,
      dataset_id: datasetId,
      chart,
      note: answer ?? null,
    }
    let report: { id: string; name: string }
    if (parsed.data.targetId) {
      const { data } = await supabase
        .from("reports")
        .select("id, name, config")
        .eq("id", parsed.data.targetId)
        .eq("project_id", projectId)
        .eq("organization_id", org.id)
        .maybeSingle()
      if (!data) return fail("Rapport introuvable.")
      const config = (data.config && typeof data.config === "object" && !Array.isArray(data.config) ? data.config : {}) as Record<string, unknown>
      const items = Array.isArray(config.items) ? config.items : []
      const { error } = await supabase
        .from("reports")
        .update({
          config: {
            ...config,
            items: [...items, item],
          } as unknown as NonNullable<Json>,
        })
        .eq("id", data.id)
        .eq("organization_id", org.id)
      if (error) return fail(translateError(error.message))
      report = { id: data.id, name: data.name }
    } else {
      const name = nameSchema.safeParse(parsed.data.newName ?? "")
      if (!name.success) return fail("Donnez un nom au nouveau rapport.")
      const { data, error } = await supabase
        .from("reports")
        .insert({
          organization_id: org.id,
          project_id: projectId,
          name: name.data,
          type: "pdf",
          config: { items: [item] } as unknown as NonNullable<Json>,
        })
        .select("id, name")
        .single()
      if (error || !data) return fail(translateError(error?.message))
      report = data
    }
    await supabase.rpc("log_activity", {
      org_id: org.id,
      action_name: "assistant.added_to_report",
      entity_name: "reports",
      target_id: report.id,
      extra: { mission_id: missionId },
    })
    revalidatePath(`/projets/${projectId}`, "layout")
    return {
      ok: true,
      data: { reportId: report.id, reportName: report.name },
      message: `Ajouté au rapport « ${report.name} ».`,
    }
  } catch (e) {
    return fail(message(e))
  }
}

// ---------------------------------------------------------------------------
// Recettes de nettoyage proposées
// ---------------------------------------------------------------------------

async function cleaningMission(projectId: string, missionId: string) {
  if (!uuid.safeParse(missionId).success) throw new Error("Mission introuvable.")
  const ctx = await projectContext(projectId, { write: true })
  const { data } = await ctx.supabase
    .from("missions")
    .select("id, question, plan, result_summary, status")
    .eq("id", missionId)
    .eq("project_id", projectId)
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  const summary = (data?.result_summary ?? {}) as Record<string, unknown>
  const plan = (data?.plan ?? {}) as { steps?: unknown }
  const steps = Array.isArray(plan.steps) ? (plan.steps as { op: string; params: Record<string, unknown> }[]) : []
  if (!data || data.status !== "termine" || summary.kind !== "cleaning" || !steps.length) {
    throw new Error("Cette mission ne contient pas de recette de nettoyage.")
  }
  return {
    ...ctx,
    mission: data,
    steps,
    datasetId: typeof summary.dataset_id === "string" ? summary.dataset_id : null,
    versionId: typeof summary.version_id === "string" ? summary.version_id : null,
  }
}

const indexesSchema = z.array(z.number().int().min(0).max(100)).min(1, "Sélectionnez au moins une étape.").max(100)

/** Applique les étapes validées par l'utilisateur (même circuit que la page Corrections). */
export async function applyMissionRecipeAction(
  projectId: string,
  missionId: string,
  stepIndexes: unknown
): Promise<ActionResult<{ jobId: string; datasetId: string }>> {
  const idx = indexesSchema.safeParse(stepIndexes)
  if (!idx.success) return fail(idx.error.issues[0]?.message ?? "Sélection invalide.")
  try {
    const { org, supabase, steps, datasetId, versionId, mission } = await cleaningMission(projectId, missionId)
    if (!datasetId || !versionId) return fail("Jeu de données introuvable.")
    const { data: dataset } = await supabase
      .from("datasets")
      .select("current_version_id")
      .eq("id", datasetId)
      .eq("organization_id", org.id)
      .maybeSingle()
    if (!dataset) return fail("Jeu de données introuvable.")
    if (dataset.current_version_id !== versionId) {
      return fail("Les données ont changé depuis cette proposition : relancez la mission pour obtenir une recette à jour.")
    }
    const selected = [...new Set(idx.data)]
      .sort((a, b) => a - b)
      .map((i) => steps[i])
      .filter(Boolean)
    if (!selected.length) return fail("Sélectionnez au moins une étape.")
    const res = await applyStepsAction(datasetId, {
      versionId,
      steps: selected,
      note: `Assistant : ${mission.question}`.slice(0, 300),
    })
    if (!res.ok) return res
    return {
      ok: true,
      data: { jobId: res.data!.jobId, datasetId },
      message: "Corrections lancées : une nouvelle version va être créée puis auditée.",
    }
  } catch (e) {
    return fail(message(e))
  }
}

export async function saveMissionRecipeAction(projectId: string, missionId: string, name: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = nameSchema.safeParse(name)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Nom invalide.")
  try {
    const { org, supabase, steps } = await cleaningMission(projectId, missionId)
    const { data, error } = await supabase
      .from("recipes")
      .insert({
        organization_id: org.id,
        project_id: projectId,
        name: parsed.data,
        steps: steps as unknown as NonNullable<Json>,
      })
      .select("id")
      .single()
    if (error || !data) return fail(translateError(error?.message))
    await supabase.rpc("log_activity", {
      org_id: org.id,
      action_name: "recipe.created",
      entity_name: "recipes",
      target_id: data.id,
      extra: { steps: steps.length, source: "assistant" },
    })
    return {
      ok: true,
      data: { id: data.id },
      message: `Recette « ${parsed.data} » enregistrée (${steps.length} étape${steps.length > 1 ? "s" : ""}).`,
    }
  } catch (e) {
    return fail(message(e))
  }
}
