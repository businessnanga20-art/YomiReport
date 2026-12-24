import "server-only"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import type { ChartType, ReportItem, WidgetConfig, WidgetPosition } from "@/components/analysis/types"
import { translateError } from "@/lib/action-result"
import type { Json } from "@/lib/supabase/database.types"
import type { createClient } from "@/lib/supabase/server"

/**
 * « Ajouter au tableau de bord » / « Ajouter au rapport » : partagé par l'assistant et
 * les découvertes. Les droits (rôle, abonnement, projet) sont vérifiés par l'appelant ;
 * les erreurs sont levées avec un message en français.
 */
const NAME_ERROR = "Donnez un nom (200 caractères au maximum)."
const name = z.string({ error: NAME_ERROR }).trim().min(1, NAME_ERROR).max(200, NAME_ERROR)
const targetSchema = z.object({
  targetId: z.string().uuid().nullable().optional(),
  newName: z.string().trim().max(200, NAME_ERROR).optional(),
  title: name,
})

type Context = { orgId: string; supabase: Awaited<ReturnType<typeof createClient>>; projectId: string }
type Analysis = { plan: Record<string, unknown>; datasetId: string; chart: ChartType; note?: string | null }
type Activity = { action: string; extra?: { [key: string]: Json } }
type Target = { id: string; name: string }

function parse(input: unknown) {
  const parsed = targetSchema.safeParse(input)
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Requête invalide.")
  return parsed.data
}

async function finish(ctx: Context, entity: "dashboards" | "reports", target: Target, activity: Activity) {
  await ctx.supabase.rpc("log_activity", {
    org_id: ctx.orgId,
    action_name: activity.action,
    entity_name: entity,
    target_id: target.id,
    extra: activity.extra ?? {},
  })
  revalidatePath(`/projets/${ctx.projectId}`, "layout")
  return target
}

export async function addAnalysisToDashboard(ctx: Context, analysis: Analysis, input: unknown, activity: Activity): Promise<Target> {
  const { targetId, newName, title } = parse(input)
  const { supabase, orgId, projectId } = ctx
  let dashboard: Target
  if (targetId) {
    const { data } = await supabase
      .from("dashboards")
      .select("id, name")
      .eq("id", targetId)
      .eq("project_id", projectId)
      .eq("organization_id", orgId)
      .maybeSingle()
    if (!data) throw new Error("Tableau de bord introuvable.")
    dashboard = data
  } else {
    if (!newName) throw new Error("Donnez un nom au nouveau tableau de bord.")
    const { data, error } = await supabase
      .from("dashboards")
      .insert({ organization_id: orgId, project_id: projectId, name: newName })
      .select("id, name")
      .single()
    if (error || !data) throw new Error(translateError(error?.message))
    dashboard = data
  }

  const { data: widgets } = await supabase
    .from("dashboard_widgets")
    .select("position")
    .eq("dashboard_id", dashboard.id)
    .eq("organization_id", orgId)
  const bottom = (widgets ?? []).reduce((max, w) => {
    const p = (w.position ?? {}) as Partial<WidgetPosition>
    return Math.max(max, (Number(p.y) || 0) + (Number(p.h) || 0))
  }, 0)
  const position: WidgetPosition = analysis.chart === "kpi" ? { x: 0, y: bottom, w: 3, h: 2 } : { x: 0, y: bottom, w: 6, h: 4 }
  const config: WidgetConfig = { title, plan: analysis.plan, dataset_id: analysis.datasetId, indicator_id: null }
  const { error } = await supabase.from("dashboard_widgets").insert({
    organization_id: orgId,
    dashboard_id: dashboard.id,
    type: analysis.chart,
    config: config as unknown as NonNullable<Json>,
    position: position as unknown as NonNullable<Json>,
  })
  if (error) throw new Error(translateError(error.message))
  return finish(ctx, "dashboards", dashboard, activity)
}

export async function addAnalysisToReport(ctx: Context, analysis: Analysis, input: unknown, activity: Activity): Promise<Target> {
  const { targetId, newName, title } = parse(input)
  const { supabase, orgId, projectId } = ctx
  const item: ReportItem = {
    id: crypto.randomUUID(),
    title,
    plan: analysis.plan,
    dataset_id: analysis.datasetId,
    chart: analysis.chart,
    note: analysis.note ?? null,
  }
  if (targetId) {
    const { data } = await supabase
      .from("reports")
      .select("id, name, config")
      .eq("id", targetId)
      .eq("project_id", projectId)
      .eq("organization_id", orgId)
      .maybeSingle()
    if (!data) throw new Error("Rapport introuvable.")
    const config = (data.config && typeof data.config === "object" && !Array.isArray(data.config) ? data.config : {}) as Record<string, unknown>
    const items = Array.isArray(config.items) ? config.items : []
    const { error } = await supabase
      .from("reports")
      .update({ config: { ...config, items: [...items, item] } as unknown as NonNullable<Json> })
      .eq("id", data.id)
      .eq("organization_id", orgId)
    if (error) throw new Error(translateError(error.message))
    return finish(ctx, "reports", { id: data.id, name: data.name }, activity)
  }
  if (!newName) throw new Error("Donnez un nom au nouveau rapport.")
  const { data, error } = await supabase
    .from("reports")
    .insert({
      organization_id: orgId,
      project_id: projectId,
      name: newName,
      type: "pdf",
      config: { items: [item] } as unknown as NonNullable<Json>,
    })
    .select("id, name")
    .single()
  if (error || !data) throw new Error(translateError(error?.message))
  return finish(ctx, "reports", data, activity)
}
