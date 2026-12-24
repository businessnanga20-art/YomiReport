"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { type AlertPreview, CONDITIONS, GRANULARITIES, canWatch } from "@/components/alerts/types"
import { type ActionResult, fail, fromZodError, translateError } from "@/lib/action-result"
import { engineFetch } from "@/lib/engine"
import { INDICATOR_COLUMNS, UUID_RE, editorContext, errorText, loadSources, toIndicatorRecord } from "@/lib/indicators"
import { enqueueJob } from "@/lib/jobs"
import { createAdminClient } from "@/lib/supabase/admin"

const uuid = z.string().regex(UUID_RE, "Identifiant invalide.")

const alertSchema = z
  .object({
    indicatorId: uuid,
    name: z.string().trim().min(1, "Donnez un nom à l'alerte.").max(200, "200 caractères au maximum."),
    condition: z.enum(CONDITIONS),
    threshold: z.number({ error: "Indiquez un nombre." }).finite().nullable(),
    dateColumn: z.string().min(1).max(200).nullable(),
    granularity: z.enum(GRANULARITIES).nullable(),
  })
  .transform((v) => ({
    ...v,
    threshold: v.condition === "no_data" ? null : v.threshold,
    granularity: v.dateColumn ? v.granularity : null,
  }))
  .superRefine((v, ctx) => {
    if (v.condition !== "no_data" && v.threshold === null) ctx.addIssue({ code: "custom", path: ["threshold"], message: "Indiquez un nombre." })
    if (v.condition.startsWith("change") && v.threshold !== null && v.threshold <= 0)
      ctx.addIssue({ code: "custom", path: ["threshold"], message: "Indiquez une variation supérieure à zéro." })
    if (v.condition !== "above" && v.condition !== "below" && !v.dateColumn)
      ctx.addIssue({ code: "custom", path: ["dateColumn"], message: "Cette condition demande une colonne de dates." })
    if (v.dateColumn && !v.granularity) ctx.addIssue({ code: "custom", path: ["granularity"], message: "Choisissez une fréquence." })
  })

export type AlertInput = z.input<typeof alertSchema>
type Editor = Awaited<ReturnType<typeof editorContext>>

function refresh(projectId: string) {
  revalidatePath(`/projets/${projectId}`, "layout")
}

async function indicatorOf(ctx: Editor, projectId: string, indicatorId: string) {
  const { data } = await ctx.supabase
    .from("indicators")
    .select(INDICATOR_COLUMNS)
    .eq("id", indicatorId)
    .eq("project_id", projectId)
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  if (!data) throw new Error("Cet indicateur n'existe plus.")
  const indicator = toIndicatorRecord(data)
  if (!canWatch(indicator.definition.plan)) throw new Error("Une alerte se pose sur un indicateur qui donne un seul chiffre.")
  return indicator
}

/** Rejoue la règle sur l'historique : l'utilisateur voit quand l'alerte se serait déclenchée. */
async function preview(ctx: Editor, projectId: string, v: z.output<typeof alertSchema>): Promise<AlertPreview> {
  const indicator = await indicatorOf(ctx, projectId, v.indicatorId)
  const source = (await loadSources(ctx.org.id, [indicator.definition.dataset_id], ctx.project.id)).get(indicator.definition.dataset_id)
  if (!source) throw new Error("Le jeu de données de cet indicateur n'est plus disponible.")
  return engineFetch<AlertPreview>("/alerts/preview", {
    organization_id: ctx.org.id,
    storage_path: source.storagePath,
    name: indicator.name.slice(0, 200),
    plan: indicator.definition.plan,
    format: indicator.format,
    unit: indicator.unit,
    rule: { condition: v.condition, threshold: v.threshold, date_column: v.dateColumn, granularity: v.granularity },
  })
}

export async function previewAlertAction(projectId: string, input: AlertInput): Promise<ActionResult<AlertPreview>> {
  const parsed = alertSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  try {
    return { ok: true, data: await preview(await editorContext(projectId), projectId, parsed.data) }
  } catch (e) {
    return fail(errorText(e))
  }
}

async function queueCheck(ctx: Editor, projectId: string, datasetIds: string[]) {
  for (const id of new Set(datasetIds.filter((d) => UUID_RE.test(d)))) {
    await enqueueJob(ctx.org.id, "alert_check", { dataset_id: id, project_id: projectId }, ctx.user.id)
  }
}

export async function saveAlertAction(projectId: string, alertId: string | null, input: AlertInput): Promise<ActionResult> {
  const parsed = alertSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  if (alertId && !uuid.safeParse(alertId).success) return fail("Alerte introuvable.")
  const v = parsed.data
  try {
    const ctx = await editorContext(projectId)
    const indicator = await indicatorOf(ctx, projectId, v.indicatorId)
    // Une règle impossible à calculer n'est jamais enregistrée.
    await preview(ctx, projectId, v)
    const values = {
      indicator_id: v.indicatorId,
      name: v.name,
      condition: v.condition,
      threshold: v.threshold,
      date_column: v.dateColumn,
      granularity: v.granularity,
    }
    if (alertId) {
      const { data, error } = await ctx.supabase
        .from("alerts")
        .update(values)
        .eq("id", alertId)
        .eq("project_id", projectId)
        .eq("organization_id", ctx.org.id)
        .select("id")
        .maybeSingle()
      if (error) return fail(translateError(error.message))
      if (!data) return fail("Alerte introuvable.")
      // La règle a changé : l'ancien résultat ne vaut plus (colonnes réservées au serveur).
      await createAdminClient()
        .from("alerts")
        .update({ state: "en_attente", last_value: null, last_period: null, last_message: null, last_checked_at: null })
        .eq("id", alertId)
        .eq("organization_id", ctx.org.id)
    } else {
      const { error } = await ctx.supabase.from("alerts").insert({ ...values, organization_id: ctx.org.id, project_id: projectId })
      if (error) return fail(translateError(error.message))
    }
    await ctx.supabase.rpc("log_activity", {
      org_id: ctx.org.id,
      action_name: alertId ? "alert.updated" : "alert.created",
      entity_name: "alerts",
      target_id: alertId ?? v.indicatorId,
    })
    await queueCheck(ctx, projectId, [indicator.definition.dataset_id])
    refresh(projectId)
    return { ok: true, message: alertId ? "Alerte modifiée." : "Alerte activée." }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function toggleAlertAction(projectId: string, alertId: string, active: boolean): Promise<ActionResult> {
  if (!uuid.safeParse(alertId).success) return fail("Alerte introuvable.")
  try {
    const ctx = await editorContext(projectId)
    const { error } = await ctx.supabase
      .from("alerts")
      .update({ active: Boolean(active) })
      .eq("id", alertId)
      .eq("project_id", projectId)
      .eq("organization_id", ctx.org.id)
    if (error) return fail(translateError(error.message))
    refresh(projectId)
    return { ok: true, message: active ? "Alerte réactivée." : "Alerte mise en pause." }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function deleteAlertAction(projectId: string, alertId: string): Promise<ActionResult> {
  if (!uuid.safeParse(alertId).success) return fail("Alerte introuvable.")
  try {
    const ctx = await editorContext(projectId)
    const { error } = await ctx.supabase.from("alerts").delete().eq("id", alertId).eq("project_id", projectId).eq("organization_id", ctx.org.id)
    if (error) return fail(translateError(error.message))
    await ctx.supabase.rpc("log_activity", { org_id: ctx.org.id, action_name: "alert.deleted", entity_name: "alerts", target_id: alertId })
    refresh(projectId)
    return { ok: true, message: "Alerte supprimée." }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function checkAlertsNowAction(projectId: string): Promise<ActionResult> {
  try {
    const ctx = await editorContext(projectId)
    const { data } = await ctx.supabase
      .from("alerts")
      .select("indicators ( definition )")
      .eq("project_id", projectId)
      .eq("organization_id", ctx.org.id)
      .eq("active", true)
    const ids = (data ?? []).map((a) => (a.indicators as unknown as { definition: { dataset_id?: string } } | null)?.definition.dataset_id ?? "")
    if (!ids.some(Boolean)) return fail("Aucune alerte active à contrôler.")
    await queueCheck(ctx, projectId, ids)
    refresh(projectId)
    return { ok: true, message: "Contrôle lancé." }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function markAlertsReadAction(projectId: string): Promise<ActionResult> {
  try {
    const ctx = await editorContext(projectId)
    const { error } = await ctx.supabase
      .from("alert_events")
      .update({ read_at: new Date().toISOString() })
      .eq("project_id", projectId)
      .eq("organization_id", ctx.org.id)
      .is("read_at", null)
    if (error) return fail(translateError(error.message))
    refresh(projectId)
    return { ok: true }
  } catch (e) {
    return fail(errorText(e))
  }
}
