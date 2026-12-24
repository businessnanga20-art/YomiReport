"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import type { WidgetOutcome } from "@/components/dashboards/types"
import type { Insight } from "@/components/insights/insight-card"
import { buildPlan, chartForPlan, specError, specSchema } from "@/components/indicators/plan-builder"
import { type Chapter, MAX_CHAPTERS } from "@/components/stories/types"
import { type ActionResult, fail, translateError } from "@/lib/action-result"
import { runAnalysis } from "@/lib/analysis"
import { sortWidgets, toWidgetRecord } from "@/lib/dashboards"
import { engineFetch } from "@/lib/engine"
import { UUID_RE, editorContext, errorText, loadSources } from "@/lib/indicators"
import { storySchema } from "@/lib/stories"
import type { Json } from "@/lib/supabase/database.types"

type Ctx = Awaited<ReturnType<typeof editorContext>>
const toJson = (chapters: unknown) => chapters as NonNullable<Json>

async function projectDatasetIds(ctx: Ctx) {
  const { data } = await ctx.supabase.from("datasets").select("id").eq("project_id", ctx.project.id).eq("organization_id", ctx.org.id)
  return new Set((data ?? []).map((d) => d.id))
}

const createSchema = z.object({
  title: z.string().trim().min(1, "Donnez un titre au récit.").max(200),
  mode: z.enum(["blank", "dashboard", "discoveries"]),
  source_id: z.string().regex(UUID_RE).nullable(),
})

export async function createStoryAction(projectId: string, input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = createSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Requête invalide.")
  const { title, mode, source_id } = parsed.data
  try {
    const ctx = await editorContext(projectId)
    const chapters = !source_id ? [] : mode === "dashboard" ? await fromDashboard(ctx, source_id) : mode === "discoveries" ? await fromDiscoveries(ctx, source_id) : []
    const { data, error } = await ctx.supabase
      .from("stories")
      .insert({ organization_id: ctx.org.id, project_id: projectId, title, chapters: toJson(chapters) })
      .select("id")
      .single()
    if (error) return fail(translateError(error.message))
    await ctx.supabase.rpc("log_activity", { org_id: ctx.org.id, action_name: "story.created", entity_name: "stories", target_id: data.id })
    revalidatePath(`/projets/${projectId}/recits`)
    return { ok: true, data }
  } catch (e) {
    return fail(errorText(e))
  }
}

async function fromDashboard(ctx: Ctx, dashboardId: string): Promise<Chapter[]> {
  const { data: dashboard } = await ctx.supabase.from("dashboards").select("id").eq("id", dashboardId).eq("project_id", ctx.project.id).maybeSingle()
  if (!dashboard) throw new Error("Tableau de bord introuvable.")
  const { data } = await ctx.supabase.from("dashboard_widgets").select("id, type, config, position").eq("dashboard_id", dashboard.id).eq("organization_id", ctx.org.id)
  return sortWidgets((data ?? []).map(toWidgetRecord))
    .slice(0, MAX_CHAPTERS)
    .map((w) => ({
      id: crypto.randomUUID(),
      title: w.config.title,
      text:
        w.type === "kpi" || w.type === "gauge"
          ? "La valeur atteint {valeur}."
          : "{premier} arrive en tête avec {valeur_premier}. À l'opposé, {dernier} ferme la marche avec {valeur_dernier}.",
      highlight: null,
      widget: { type: w.type, config: w.config },
    }))
}

async function fromDiscoveries(ctx: Ctx, datasetId: string): Promise<Chapter[]> {
  if (!(await projectDatasetIds(ctx)).has(datasetId)) throw new Error("Ce jeu de données n'est pas disponible dans ce projet.")
  const source = (await loadSources(ctx.org.id, [datasetId], ctx.project.id)).get(datasetId)
  if (!source) throw new Error("Ce jeu de données n'est pas encore prêt.")
  const { data: columns } = await ctx.supabase
    .from("columns")
    .select("name, detected_type, semantic_role, is_sensitive")
    .eq("dataset_version_id", source.versionId)
    .eq("organization_id", ctx.org.id)
    .order("position")
    .limit(500)
  const found = await engineFetch<{ insights: Insight[] }>(
    "/insights/discover",
    { organization_id: ctx.org.id, storage_path: source.storagePath, columns: columns ?? [] },
    { timeoutMs: 110_000 }
  )
  const chapters = found.insights
    .filter((i) => i.kind !== "prevision")
    .slice(0, 8)
    .map((i) => ({
      id: crypto.randomUUID(),
      title: i.title.slice(0, 200),
      text: [i.text, i.caution].filter(Boolean).join("\n\n"),
      highlight: null,
      widget: { type: i.result.chart, config: { title: i.title.slice(0, 200), plan: i.plan, dataset_id: datasetId } },
    }))
  if (!chapters.length) throw new Error("Aucune découverte nette dans ces données : partez plutôt d'un tableau de bord ou d'une page blanche.")
  return chapters
}

export async function saveStoryAction(projectId: string, input: unknown): Promise<ActionResult> {
  const parsed = storySchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Ce récit ne peut pas être enregistré.")
  const { id, title, intro, chapters } = parsed.data
  try {
    const ctx = await editorContext(projectId)
    const allowed = await projectDatasetIds(ctx)
    if (chapters.some((c) => c.widget && !allowed.has(c.widget.config.dataset_id))) return fail("Un graphique utilise des données d'un autre projet.")
    const { data, error } = await ctx.supabase
      .from("stories")
      .update({ title, intro, chapters: toJson(chapters) })
      .eq("id", id)
      .eq("project_id", projectId)
      .eq("organization_id", ctx.org.id)
      .select("id")
    if (error) return fail(translateError(error.message))
    if (!data.length) return fail("Récit introuvable.")
    await ctx.supabase.rpc("log_activity", { org_id: ctx.org.id, action_name: "story.updated", entity_name: "stories", target_id: id })
    revalidatePath(`/projets/${projectId}/recits`, "layout")
    return { ok: true, message: "Récit enregistré." }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function deleteStoryAction(projectId: string, id: string): Promise<ActionResult> {
  if (!UUID_RE.test(id)) return fail("Récit introuvable.")
  try {
    const { org, supabase } = await editorContext(projectId)
    await supabase.from("share_links").update({ revoked: true }).eq("target_type", "story").eq("target_id", id).eq("organization_id", org.id)
    const { error } = await supabase.from("stories").delete().eq("id", id).eq("project_id", projectId).eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    revalidatePath(`/projets/${projectId}/recits`)
    return { ok: true, message: "Récit supprimé." }
  } catch (e) {
    return fail(errorText(e))
  }
}

const previewSchema = z.object({ dataset_id: z.string().regex(UUID_RE), title: z.string().trim().min(1, "Donnez un titre au graphique.").max(200), spec: specSchema })

/** Construit et calcule le graphique d'un chapitre (rien n'est enregistré). */
export async function previewChapterAction(
  projectId: string,
  input: unknown
): Promise<ActionResult<{ widget: NonNullable<Chapter["widget"]>; outcome: WidgetOutcome }>> {
  const parsed = previewSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Requête invalide.")
  const { dataset_id, title, spec } = parsed.data
  try {
    const ctx = await editorContext(projectId)
    if (!(await projectDatasetIds(ctx)).has(dataset_id)) return fail("Ce jeu de données n'est pas disponible dans ce projet.")
    const source = (await loadSources(ctx.org.id, [dataset_id], ctx.project.id)).get(dataset_id)
    if (!source) return fail("Ce jeu de données n'est pas encore prêt.")
    const problem = specError(spec, source.columns)
    if (problem) return fail(problem)
    const plan = buildPlan(spec, title, source.columns)
    const run = await runAnalysis(dataset_id, plan)
    if (!run.ok) return fail(run.error)
    return { ok: true, data: { widget: { type: chartForPlan(plan), config: { title, plan, dataset_id } }, outcome: { ok: true, result: run.result } } }
  } catch (e) {
    return fail(errorText(e))
  }
}
