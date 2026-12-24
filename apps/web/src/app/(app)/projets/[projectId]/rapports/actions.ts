"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { type ActionResult, fail, fromZodError, translateError } from "@/lib/action-result"
import { requireOrg } from "@/lib/auth"
import { EngineError, engineFetch } from "@/lib/engine"
import { enqueueJob } from "@/lib/jobs"
import { checkLimit, checkWritable, hasFeature, incrementUsage } from "@/lib/limits"
import { parseConfig } from "@/lib/reports"
import type { Json } from "@/lib/supabase/database.types"
import { createClient } from "@/lib/supabase/server"
import { RELATIVE_PERIODS, REPORT_KINDS, type ReportCommentary, type ReportConfig } from "@/components/reports/types"

const uuid = z.string().uuid()
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide.")

const periodSchema = z
  .object({
    column: z.string().min(1).max(200),
    start: isoDate.nullish(),
    end: isoDate.nullish(),
    relative: z.enum(RELATIVE_PERIODS.map((p) => p.value) as [string, ...string[]]).nullish(),
  })
  .refine((p) => !(p.start && p.end) || p.start <= p.end, { message: "La date de début est après la date de fin." })

const reportSchema = z.object({
  name: z.string().trim().min(1, "Donnez un nom au rapport.").max(200, "200 caractères au maximum."),
  type: z.enum(REPORT_KINDS),
  dataset_id: uuid.nullish(),
  period: periodSchema.nullish(),
  compare_previous: z.boolean().default(true),
  indicator_ids: z.array(uuid).max(60, "60 indicateurs au maximum.").default([]),
  dashboard_id: uuid.nullish(),
  subtitle: z.string().trim().max(200).nullish(),
  include_quality: z.boolean().default(true),
  include_dictionary: z.boolean().default(true),
  include_data: z.boolean().default(true),
})

export type ReportFormInput = z.input<typeof reportSchema>

const commentarySchema = z.object({
  summary: z.string().max(4000, "4 000 caractères au maximum.").default(""),
  strengths: z.string().max(4000).default(""),
  attention: z.string().max(4000).default(""),
  source: z.enum(["ia", "automatique", "utilisateur"]).default("utilisateur"),
})

function errorMessage(e: unknown): string {
  if (e instanceof EngineError) return e.message
  if (e instanceof Error && /[éèàçù]|\.$/.test(e.message)) return e.message
  return translateError(e instanceof Error ? e.message : null)
}

function refresh(projectId: string) {
  revalidatePath(`/projets/${projectId}/rapports`)
  revalidatePath("/rapports")
}

/** Droits d'édition, abonnement actif, projet non archivé. */
async function projectEditor(projectId: string) {
  if (!uuid.safeParse(projectId).success) throw new Error("Projet introuvable.")
  const ctx = await requireOrg()
  if (ctx.role === "viewer") throw new Error("Action réservée aux analystes et administrateurs.")
  const supabase = await createClient()
  const { data: project } = await supabase
    .from("projects")
    .select("id, archived")
    .eq("id", projectId)
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  if (!project) throw new Error("Projet introuvable.")
  const writable = await checkWritable(ctx.org.id)
  if (!writable.ok) throw new Error(writable.message)
  if (project.archived) throw new Error("Ce projet est archivé : restaurez-le pour le modifier.")
  return { ...ctx, supabase, project }
}

async function reportEditor(reportId: string) {
  if (!uuid.safeParse(reportId).success) throw new Error("Rapport introuvable.")
  const base = await requireOrg()
  const supabase = await createClient()
  const { data: report } = await supabase
    .from("reports")
    .select("id, project_id, name, type, template, config, last_file_path")
    .eq("id", reportId)
    .eq("organization_id", base.org.id)
    .maybeSingle()
  if (!report) throw new Error("Rapport introuvable.")
  const ctx = await projectEditor(report.project_id)
  return { ...ctx, report, config: parseConfig(report.config) }
}

/** Vérifie que les références du rapport appartiennent au projet. */
async function checkReferences(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: string,
  projectId: string,
  values: z.output<typeof reportSchema>
): Promise<string | null> {
  if (values.dataset_id) {
    const { data } = await supabase
      .from("datasets")
      .select("id, status, current_version_id")
      .eq("id", values.dataset_id)
      .eq("project_id", projectId)
      .eq("organization_id", orgId)
      .maybeSingle()
    if (!data || !data.current_version_id) return "Ce jeu de données n'est pas disponible dans ce projet."
  } else if (values.type === "audit") {
    return "Choisissez le jeu de données à auditer."
  }
  if (values.indicator_ids.length) {
    const { data } = await supabase
      .from("indicators")
      .select("id")
      .in("id", values.indicator_ids)
      .eq("project_id", projectId)
      .eq("organization_id", orgId)
    if ((data ?? []).length !== new Set(values.indicator_ids).size) return "Certains indicateurs choisis n'existent plus."
  }
  if (values.dashboard_id) {
    const { data } = await supabase
      .from("dashboards")
      .select("id")
      .eq("id", values.dashboard_id)
      .eq("project_id", projectId)
      .eq("organization_id", orgId)
      .maybeSingle()
    if (!data) return "Ce tableau de bord n'existe plus."
  }
  return null
}

function configFrom(values: z.output<typeof reportSchema>, previous: ReportConfig = {}): ReportConfig {
  return {
    ...previous,
    dataset_id: values.dataset_id ?? null,
    period: values.period ? { column: values.period.column, start: values.period.start ?? null, end: values.period.end ?? null, relative: values.period.relative ?? null } : null,
    compare_previous: values.compare_previous,
    indicator_ids: Array.from(new Set(values.indicator_ids)),
    dashboard_id: values.dashboard_id ?? null,
    subtitle: values.subtitle || null,
    include_quality: values.include_quality,
    include_dictionary: values.include_dictionary,
    include_data: values.include_data,
  }
}

// ---------------------------------------------------------------------------
// Création, modification, suppression
// ---------------------------------------------------------------------------

export async function saveReportAction(
  projectId: string,
  reportId: string | null,
  input: ReportFormInput
): Promise<ActionResult<{ id: string }>> {
  const parsed = reportSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  try {
    const values = parsed.data
    if (reportId) {
      const { supabase, org, report, config } = await reportEditor(reportId)
      if (report.project_id !== projectId) return fail("Rapport introuvable.")
      const problem = await checkReferences(supabase, org.id, projectId, values)
      if (problem) return fail(problem)
      const { error } = await supabase
        .from("reports")
        .update({ name: values.name, type: values.type, config: configFrom(values, config) as NonNullable<Json> })
        .eq("id", reportId)
        .eq("organization_id", org.id)
      if (error) return fail(translateError(error.message))
      refresh(projectId)
      return { ok: true, data: { id: reportId }, message: "Rapport enregistré." }
    }
    const { supabase, org } = await projectEditor(projectId)
    const problem = await checkReferences(supabase, org.id, projectId, values)
    if (problem) return fail(problem)
    const { data, error } = await supabase
      .from("reports")
      .insert({
        organization_id: org.id,
        project_id: projectId,
        name: values.name,
        type: values.type,
        config: configFrom(values) as NonNullable<Json>,
      })
      .select("id")
      .single()
    if (error) return fail(translateError(error.message))
    refresh(projectId)
    return { ok: true, data: { id: data.id }, message: "Rapport créé." }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

export async function deleteReportAction(reportId: string): Promise<ActionResult> {
  try {
    const { supabase, org, report, config } = await reportEditor(reportId)
    const paths = Array.from(
      new Set([report.last_file_path, ...(config.history ?? []).map((h) => h.path)].filter((p): p is string => Boolean(p)))
    ).filter((p) => p.startsWith(`${org.id}/${report.id}/`))
    const { error } = await supabase.from("reports").delete().eq("id", reportId).eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    if (paths.length) await supabase.storage.from("reports").remove(paths)
    refresh(report.project_id)
    return { ok: true, message: "Rapport supprimé." }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

/** « Enregistrer comme modèle » : le rapport se regénère en un clic sur une autre période ou un autre fichier. */
export async function setTemplateAction(reportId: string, template: boolean): Promise<ActionResult> {
  try {
    const { supabase, org, report } = await reportEditor(reportId)
    const { error } = await supabase.from("reports").update({ template }).eq("id", reportId).eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    refresh(report.project_id)
    return { ok: true, message: template ? "Rapport enregistré comme modèle." : "Le rapport n'est plus un modèle." }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

export async function removeItemAction(reportId: string, itemId: string): Promise<ActionResult> {
  try {
    const { supabase, org, report, config } = await reportEditor(reportId)
    const raw = (report.config ?? {}) as Record<string, unknown>
    const items = (config.items ?? []).filter((i) => i.id !== itemId)
    const { error } = await supabase
      .from("reports")
      .update({ config: { ...raw, items } as NonNullable<Json> })
      .eq("id", reportId)
      .eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    refresh(report.project_id)
    return { ok: true, message: "Analyse retirée du rapport." }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

// ---------------------------------------------------------------------------
// Commentaires
// ---------------------------------------------------------------------------

export async function saveCommentaryAction(
  reportId: string,
  commentary: ReportCommentary,
  notes: Record<string, string>
): Promise<ActionResult> {
  const parsed = commentarySchema.safeParse(commentary)
  if (!parsed.success) return fromZodError(parsed.error)
  const notesParsed = z.record(z.string().max(80), z.string().max(2000, "Commentaire trop long (2 000 caractères).")).safeParse(notes)
  if (!notesParsed.success) return fromZodError(notesParsed.error)
  try {
    const { supabase, org, report, config } = await reportEditor(reportId)
    const raw = (report.config ?? {}) as Record<string, unknown>
    const empty = !parsed.data.summary.trim() && !parsed.data.strengths.trim() && !parsed.data.attention.trim()
    const items = (config.items ?? []).map((i) =>
      i.id in notesParsed.data ? { ...i, note: notesParsed.data[i.id].trim() || null } : i
    )
    const { error } = await supabase
      .from("reports")
      .update({ config: { ...raw, items, commentary: empty ? null : parsed.data } as NonNullable<Json> })
      .eq("id", reportId)
      .eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    refresh(report.project_id)
    return { ok: true, message: empty ? "Commentaire effacé : une synthèse automatique sera utilisée." : "Commentaire enregistré." }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

/** Brouillon rédigé par l'IA à partir des résultats agrégés (jamais de lignes brutes), à relire avant export. */
export async function draftCommentaryAction(
  reportId: string
): Promise<ActionResult<{ commentary: ReportCommentary; source: "ia" | "automatique" }>> {
  try {
    const { org, user, report } = await reportEditor(reportId)
    const limit = await checkLimit(org.id, "ai_questions")
    if (!limit.ok) return fail(limit.message)
    const res = await engineFetch<{ commentary: ReportCommentary; source: "ia" | "automatique" }>(
      "/reports/commentary",
      { organization_id: org.id, report_id: report.id, user_id: user.id },
      { timeoutMs: 180_000 }
    )
    if (res.source === "ia") await incrementUsage(org.id, { ai_questions: 1 })
    return {
      ok: true,
      data: res,
      message:
        res.source === "ia"
          ? "Brouillon rédigé par l'IA : relisez-le puis enregistrez."
          : "L'IA n'est pas disponible : une synthèse automatique a été proposée.",
    }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

// ---------------------------------------------------------------------------
// Génération
// ---------------------------------------------------------------------------

const overridesSchema = z
  .object({
    period: periodSchema.nullish(),
    usePeriod: z.boolean().default(false),
    dataset_id: uuid.nullish(),
  })
  .default({ usePeriod: false })

/**
 * Lance la génération (file de traitements). `overrides` : regénération d'un modèle
 * sur une autre période ou un autre fichier de même structure, sans modifier le rapport.
 */
export async function generateReportAction(
  reportId: string,
  overrides?: z.input<typeof overridesSchema>
): Promise<ActionResult<{ jobId: string }>> {
  const parsed = overridesSchema.safeParse(overrides)
  if (!parsed.success) return fromZodError(parsed.error)
  try {
    const { supabase, org, user, report, config } = await reportEditor(reportId)
    const datasetId = parsed.data.dataset_id ?? config.dataset_id
    if (report.type === "audit" && !datasetId) return fail("Choisissez le jeu de données à auditer.")
    if (report.type !== "audit" && !config.indicator_ids?.length && !config.dashboard_id && !config.items?.length) {
      return fail("Ajoutez au moins un indicateur, un tableau de bord ou une analyse avant de générer ce rapport.")
    }
    if (parsed.data.dataset_id) {
      const { data } = await supabase
        .from("datasets")
        .select("id, current_version_id")
        .eq("id", parsed.data.dataset_id)
        .eq("project_id", report.project_id)
        .eq("organization_id", org.id)
        .maybeSingle()
      if (!data?.current_version_id) return fail("Ce jeu de données n'est pas disponible dans ce projet.")
    }
    const { data: running } = await supabase
      .from("jobs")
      .select("id")
      .eq("organization_id", org.id)
      .eq("type", "report")
      .eq("payload->>report_id", reportId)
      .in("status", ["en_attente", "en_cours"])
      .limit(1)
    if (running?.length) return { ok: true, data: { jobId: running[0].id }, message: "Ce rapport est déjà en cours de génération." }

    const payload: Record<string, unknown> = {
      report_id: reportId,
      project_id: report.project_id,
      branding: await hasFeature(org.id, "custom_logo"),
    }
    if (parsed.data.usePeriod) payload.period = parsed.data.period ?? null
    if (parsed.data.dataset_id) payload.dataset_id = parsed.data.dataset_id
    const jobId = await enqueueJob(org.id, "report", payload, user.id)
    return { ok: true, data: { jobId }, message: "Génération lancée." }
  } catch (e) {
    return fail(errorMessage(e))
  }
}
