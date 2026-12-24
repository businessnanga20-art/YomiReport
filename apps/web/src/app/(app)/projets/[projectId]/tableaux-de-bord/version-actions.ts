"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import type { ChartType, WidgetConfig, WidgetPosition } from "@/components/analysis/types"
import { type ActionResult, fail, translateError } from "@/lib/action-result"
import { dashboardContext, toWidgetRecord } from "@/lib/dashboards"
import { UUID_RE, errorText } from "@/lib/indicators"
import type { Json } from "@/lib/supabase/database.types"

type J = NonNullable<Json>
type Ctx = Awaited<ReturnType<typeof dashboardContext>>
type Snapshot = { filters: Json; layout?: Json; widgets: { type: ChartType; config: WidgetConfig; position: WidgetPosition }[] }
export type DashboardVersion = { id: string; label: string; createdAt: string; widgets: number }

const KEEP = 30

export async function listDashboardVersionsAction(dashboardId: string): Promise<ActionResult<DashboardVersion[]>> {
  try {
    const { supabase, dashboard } = await dashboardContext(dashboardId, { write: true })
    const { data, error } = await supabase.from("dashboard_versions").select("id, label, created_at, snapshot").eq("dashboard_id", dashboard.id).order("created_at", { ascending: false }).limit(KEEP)
    if (error) return fail(translateError(error.message))
    return { ok: true, data: data.map((v) => ({ id: v.id, label: v.label, createdAt: v.created_at, widgets: (v.snapshot as Snapshot | null)?.widgets?.length ?? 0 })) }
  } catch (e) {
    return fail(errorText(e))
  }
}

async function snapshot({ supabase, dashboard, org }: Ctx, label: string) {
  const { data: rows, error: readError } = await supabase.from("dashboard_widgets").select("id, type, config, position").eq("dashboard_id", dashboard.id).eq("organization_id", org.id)
  if (readError) throw new Error(translateError(readError.message))
  const widgets = rows.map(toWidgetRecord).map(({ type, config, position }) => ({ type, config, position }))
  const { error } = await supabase
    .from("dashboard_versions")
    .insert({ organization_id: org.id, dashboard_id: dashboard.id, label, snapshot: { filters: dashboard.filters, layout: dashboard.layout, widgets } as unknown as J })
  if (error) throw new Error(translateError(error.message))
  return rows.map((r) => r.id)
}

export async function saveDashboardVersionAction(dashboardId: string, label: string): Promise<ActionResult> {
  const parsed = z.string().trim().min(1, "Donnez un nom à cette version.").max(200).safeParse(label)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  try {
    const ctx = await dashboardContext(dashboardId, { write: true })
    const { count } = await ctx.supabase.from("dashboard_versions").select("id", { count: "exact", head: true }).eq("dashboard_id", ctx.dashboard.id)
    if ((count ?? 0) >= KEEP) return fail(`${KEEP} versions au maximum : supprimez-en une avant d'en enregistrer une autre.`)
    await snapshot(ctx, parsed.data)
    return { ok: true, message: "Version enregistrée." }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function restoreDashboardVersionAction(dashboardId: string, versionId: string): Promise<ActionResult> {
  if (!UUID_RE.test(versionId)) return fail("Version introuvable.")
  try {
    const ctx = await dashboardContext(dashboardId, { write: true })
    const { supabase, dashboard, org } = ctx
    const { data: version } = await supabase.from("dashboard_versions").select("label, snapshot").eq("id", versionId).eq("dashboard_id", dashboard.id).maybeSingle()
    if (!version) return fail("Version introuvable.")
    const saved = version.snapshot as unknown as Snapshot
    // L'état actuel est gardé : la restauration peut toujours être annulée.
    const previous = await snapshot(ctx, `Avant le retour à « ${version.label} »`.slice(0, 200))
    if (saved.widgets?.length) {
      const { error } = await supabase
        .from("dashboard_widgets")
        .insert(saved.widgets.map((w) => ({ organization_id: org.id, dashboard_id: dashboard.id, type: w.type, config: w.config as unknown as J, position: w.position as unknown as J })))
      if (error) return fail(translateError(error.message))
    }
    if (previous.length) {
      const { error } = await supabase.from("dashboard_widgets").delete().in("id", previous).eq("dashboard_id", dashboard.id)
      if (error) return fail(translateError(error.message))
    }
    const { error } = await supabase.from("dashboards").update({ filters: (saved.filters ?? {}) as J, ...(saved.layout ? { layout: saved.layout as J } : {}) }).eq("id", dashboard.id).eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    revalidatePath(`/projets/${dashboard.project_id}/tableaux-de-bord`, "layout")
    return { ok: true, message: `Version « ${version.label} » restaurée.` }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function deleteDashboardVersionAction(dashboardId: string, versionId: string): Promise<ActionResult> {
  if (!UUID_RE.test(versionId)) return fail("Version introuvable.")
  try {
    const { supabase, dashboard } = await dashboardContext(dashboardId, { write: true })
    const { error } = await supabase.from("dashboard_versions").delete().eq("id", versionId).eq("dashboard_id", dashboard.id)
    return error ? fail(translateError(error.message)) : { ok: true, message: "Version supprimée." }
  } catch (e) {
    return fail(errorText(e))
  }
}
