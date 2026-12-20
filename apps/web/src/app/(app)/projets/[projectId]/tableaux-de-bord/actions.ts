"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import type { ChartType, WidgetConfig } from "@/components/analysis/types"
import { type FilterState, type WidgetOutcome, type WidgetRecord, packPositions } from "@/components/dashboards/types"
import { buildPlan, chartForPlan, specError, specSchema } from "@/components/indicators/plan-builder"
import { type ActionResult, fail, translateError } from "@/lib/action-result"
import {
  CHART_TYPES,
  cleanFilterState,
  computeWidgets,
  dashboardContext,
  defaultSettings,
  defaultSize,
  parseSettings,
  sortWidgets,
  toWidgetRecord,
} from "@/lib/dashboards"
import {
  INDICATOR_COLUMNS,
  type IndicatorRecord,
  UUID_RE,
  editorContext,
  errorText,
  insertProposals,
  loadSources,
  toIndicatorRecord,
} from "@/lib/indicators"
import { hashPassword } from "@/lib/share"
import type { Json } from "@/lib/supabase/database.types"

const uuid = z.string().regex(UUID_RE, "Identifiant invalide.")
type J = NonNullable<Json>

function refresh(projectId: string, dashboardId?: string) {
  revalidatePath(`/projets/${projectId}/tableaux-de-bord`)
  if (dashboardId) revalidatePath(`/projets/${projectId}/tableaux-de-bord/${dashboardId}`)
}

function widgetFromIndicator(ind: IndicatorRecord, chart?: ChartType | null): { type: ChartType; config: WidgetConfig } {
  const type = chart ?? chartForPlan(ind.definition.plan)
  return {
    type,
    config: {
      title: ind.name,
      plan: ind.definition.plan,
      dataset_id: ind.definition.dataset_id,
      indicator_id: ind.id,
      format: ind.format,
      unit: ind.unit,
      target: ind.target,
    },
  }
}

// ---------------------------------------------------------------------------
// Création (vide ou génération automatique)
// ---------------------------------------------------------------------------

const createInput = z.object({
  name: z.string().trim().min(1, "Donnez un nom au tableau de bord.").max(200, "200 caractères au maximum."),
  mode: z.enum(["empty", "auto"]),
  dataset_id: uuid.nullable().optional(),
  indicator_ids: z.array(uuid).max(40).default([]),
  proposal_keys: z.array(z.string().min(1).max(120)).max(40).default([]),
})
export type CreateDashboardInput = z.input<typeof createInput>

export async function createDashboardAction(projectId: string, input: CreateDashboardInput): Promise<ActionResult<{ id: string }>> {
  const parsed = createInput.safeParse(input)
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "Certains champs sont à corriger.", { name: parsed.error.issues.find((i) => i.path[0] === "name")?.message ?? "" })
  }
  const v = parsed.data
  try {
    const ctx = await editorContext(projectId)
    let settings = parseSettings({})
    const widgets: { type: ChartType; config: WidgetConfig }[] = []

    if (v.mode === "auto") {
      if (!v.dataset_id) return fail("Choisissez le jeu de données à analyser.")
      if (!v.indicator_ids.length && !v.proposal_keys.length) return fail("Cochez au moins un indicateur à afficher.")
      const sources = await loadSources(ctx.org.id, [v.dataset_id])
      const source = sources.get(v.dataset_id)
      if (!source) return fail("Ce jeu de données n'est pas disponible (supprimé ou pas encore importé).")
      settings = defaultSettings(source)
      const fromProposals = v.proposal_keys.length ? await insertProposals(ctx, projectId, v.dataset_id, v.proposal_keys) : []
      const ids = [...new Set([...v.indicator_ids, ...fromProposals])]
      const { data } = await ctx.supabase.from("indicators").select(INDICATOR_COLUMNS).in("id", ids).eq("project_id", projectId).eq("organization_id", ctx.org.id)
      const inds = (data ?? []).map(toIndicatorRecord)
      // Chiffres clés d'abord, puis graphiques, puis tableaux.
      const rank = (t: ChartType) => (t === "kpi" || t === "gauge" ? 0 : t === "table" || t === "pivot" ? 2 : 1)
      const ordered = ids
        .map((id) => inds.find((i) => i.id === id))
        .filter((i): i is IndicatorRecord => Boolean(i))
        .map((i) => widgetFromIndicator(i))
        .sort((a, b) => rank(a.type) - rank(b.type))
      widgets.push(...ordered)
    }

    const { data: dashboard, error } = await ctx.supabase
      .from("dashboards")
      .insert({ organization_id: ctx.org.id, project_id: projectId, name: v.name, filters: settings as unknown as J, layout: [] as unknown as J })
      .select("id")
      .single()
    if (error) return fail(translateError(error.message))

    if (widgets.length) {
      const packed = packPositions(widgets.map((w, i) => ({ id: String(i), ...w, position: { x: 0, y: 0, ...defaultSize(w.type) } })))
      const { error: wErr } = await ctx.supabase.from("dashboard_widgets").insert(
        packed.map((w) => ({
          organization_id: ctx.org.id,
          dashboard_id: dashboard.id,
          type: w.type,
          config: w.config as unknown as J,
          position: w.position as unknown as J,
        }))
      )
      if (wErr) return fail(translateError(wErr.message))
    }
    refresh(projectId)
    revalidatePath(`/projets/${projectId}/indicateurs`)
    return { ok: true, data: { id: dashboard.id }, message: "Tableau de bord créé." }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function renameDashboardAction(dashboardId: string, name: string): Promise<ActionResult> {
  const parsed = z.string().trim().min(1, "Donnez un nom au tableau de bord.").max(200, "200 caractères au maximum.").safeParse(name)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  try {
    const { supabase, dashboard, org } = await dashboardContext(dashboardId, { write: true })
    const { error } = await supabase.from("dashboards").update({ name: parsed.data }).eq("id", dashboard.id).eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    refresh(dashboard.project_id, dashboard.id)
    return { ok: true, message: "Nom enregistré." }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function deleteDashboardAction(dashboardId: string): Promise<ActionResult> {
  try {
    const { supabase, dashboard, org } = await dashboardContext(dashboardId, { write: true })
    await supabase.from("share_links").update({ revoked: true }).eq("target_type", "dashboard").eq("target_id", dashboard.id).eq("organization_id", org.id)
    const { error } = await supabase.from("dashboards").delete().eq("id", dashboard.id).eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    refresh(dashboard.project_id)
    return { ok: true, message: "Tableau de bord supprimé." }
  } catch (e) {
    return fail(errorText(e))
  }
}

const settingsInput = z.object({
  dataset_id: uuid.nullable(),
  date_column: z.string().max(200).nullable(),
  filter_columns: z.array(z.string().min(1).max(200)).max(8, "8 filtres au maximum."),
})

export async function updateDashboardSettingsAction(dashboardId: string, input: z.input<typeof settingsInput>): Promise<ActionResult> {
  const parsed = settingsInput.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Réglages invalides.")
  try {
    const { supabase, dashboard, org } = await dashboardContext(dashboardId, { write: true })
    const v = parsed.data
    if (v.dataset_id) {
      const source = (await loadSources(org.id, [v.dataset_id])).get(v.dataset_id)
      if (!source) return fail("Ce jeu de données n'est pas disponible.")
      const names = new Set(source.columns.map((c) => c.name))
      if (v.date_column && !names.has(v.date_column)) return fail("La colonne de dates n'existe pas dans ce jeu de données.")
      if (v.filter_columns.some((c) => !names.has(c))) return fail("Une colonne de filtre n'existe pas dans ce jeu de données.")
    }
    const { error } = await supabase
      .from("dashboards")
      .update({ filters: { dataset_id: v.dataset_id, date_column: v.date_column, filter_columns: v.filter_columns } as unknown as J })
      .eq("id", dashboard.id)
      .eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    refresh(dashboard.project_id, dashboard.id)
    return { ok: true, message: "Filtres du tableau de bord enregistrés." }
  } catch (e) {
    return fail(errorText(e))
  }
}

// ---------------------------------------------------------------------------
// Éléments
// ---------------------------------------------------------------------------

const chartType = z.enum(CHART_TYPES as [ChartType, ...ChartType[]])
const addInput = z.discriminatedUnion("source", [
  z.object({ source: z.literal("indicator"), indicator_id: uuid, chart: chartType.nullable().optional() }),
  z.object({
    source: z.literal("custom"),
    dataset_id: uuid,
    title: z.string().trim().min(1, "Donnez un titre à l'élément.").max(200),
    spec: specSchema,
    format: z.enum(["nombre", "pourcentage", "monnaie"]).default("nombre"),
    unit: z.string().trim().max(40).nullable().optional(),
  }),
])
export type AddWidgetInput = z.input<typeof addInput>

export async function addWidgetAction(
  dashboardId: string,
  input: AddWidgetInput,
  filters: FilterState
): Promise<ActionResult<{ widget: WidgetRecord; outcome: WidgetOutcome }>> {
  const parsed = addInput.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Élément invalide.")
  const v = parsed.data
  try {
    const { supabase, dashboard, org } = await dashboardContext(dashboardId, { write: true })
    let item: { type: ChartType; config: WidgetConfig }
    if (v.source === "indicator") {
      const { data } = await supabase
        .from("indicators")
        .select(INDICATOR_COLUMNS)
        .eq("id", v.indicator_id)
        .eq("project_id", dashboard.project_id)
        .eq("organization_id", org.id)
        .maybeSingle()
      if (!data) return fail("Cet indicateur n'existe plus.")
      item = widgetFromIndicator(toIndicatorRecord(data), v.chart)
    } else {
      const { data: ds } = await supabase.from("datasets").select("id").eq("id", v.dataset_id).eq("project_id", dashboard.project_id).maybeSingle()
      if (!ds) return fail("Ce jeu de données n'appartient pas au projet.")
      const source = (await loadSources(org.id, [v.dataset_id])).get(v.dataset_id)
      if (!source) return fail("Ce jeu de données n'est pas disponible.")
      const err = specError(v.spec, source.columns)
      if (err) return fail(err)
      const plan = buildPlan(v.spec, v.title, source.columns)
      item = {
        type: chartForPlan(plan),
        config: { title: v.title, plan, dataset_id: v.dataset_id, indicator_id: null, format: v.format, unit: v.unit || null, target: null },
      }
    }

    const { data: existing } = await supabase.from("dashboard_widgets").select("id, type, config, position").eq("dashboard_id", dashboard.id).eq("organization_id", org.id)
    const list = sortWidgets((existing ?? []).map(toWidgetRecord))
    const size = defaultSize(item.type)
    const packed = packPositions([...list, { id: "__new__", type: item.type, config: item.config, position: { x: 0, y: 0, ...size } }])
    const position = packed[packed.length - 1].position

    const { data: row, error } = await supabase
      .from("dashboard_widgets")
      .insert({ organization_id: org.id, dashboard_id: dashboard.id, type: item.type, config: item.config as unknown as J, position: position as unknown as J })
      .select("id, type, config, position")
      .single()
    if (error) return fail(translateError(error.message))
    const widget = toWidgetRecord(row)
    const sources = await loadSources(org.id, [widget.config.dataset_id])
    const outcomes = await computeWidgets([widget], sources, parseSettings(dashboard.filters), cleanFilterState(filters))
    refresh(dashboard.project_id, dashboard.id)
    return { ok: true, data: { widget, outcome: outcomes[widget.id] }, message: "Élément ajouté." }
  } catch (e) {
    return fail(errorText(e))
  }
}

const updateWidgetInput = z.object({ title: z.string().trim().min(1, "Le titre est obligatoire.").max(200).optional(), type: chartType.optional() })

export async function updateWidgetAction(dashboardId: string, widgetId: string, input: z.input<typeof updateWidgetInput>): Promise<ActionResult> {
  const parsed = updateWidgetInput.safeParse(input)
  if (!parsed.success || !UUID_RE.test(widgetId)) return fail(parsed.error?.issues[0]?.message ?? "Élément introuvable.")
  try {
    const { supabase, dashboard, org } = await dashboardContext(dashboardId, { write: true })
    const { data: row } = await supabase.from("dashboard_widgets").select("id, type, config, position").eq("id", widgetId).eq("dashboard_id", dashboard.id).eq("organization_id", org.id).maybeSingle()
    if (!row) return fail("Cet élément n'existe plus.")
    const w = toWidgetRecord(row)
    const config = { ...w.config, ...(parsed.data.title ? { title: parsed.data.title } : {}) }
    const { error } = await supabase
      .from("dashboard_widgets")
      .update({ type: parsed.data.type ?? w.type, config: config as unknown as J })
      .eq("id", w.id)
      .eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    refresh(dashboard.project_id, dashboard.id)
    return { ok: true }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function removeWidgetAction(dashboardId: string, widgetId: string): Promise<ActionResult> {
  if (!UUID_RE.test(widgetId)) return fail("Élément introuvable.")
  try {
    const { supabase, dashboard, org } = await dashboardContext(dashboardId, { write: true })
    const { error } = await supabase.from("dashboard_widgets").delete().eq("id", widgetId).eq("dashboard_id", dashboard.id).eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    refresh(dashboard.project_id, dashboard.id)
    return { ok: true, message: "Élément retiré." }
  } catch (e) {
    return fail(errorText(e))
  }
}

const layoutInput = z
  .array(
    z.object({
      id: uuid,
      position: z.object({
        x: z.number().int().min(0).max(11),
        y: z.number().int().min(0).max(1000),
        w: z.number().int().min(2).max(12),
        h: z.number().int().min(1).max(4),
      }),
    })
  )
  .max(100)

export async function saveLayoutAction(dashboardId: string, layout: z.input<typeof layoutInput>): Promise<ActionResult> {
  const parsed = layoutInput.safeParse(layout)
  if (!parsed.success) return fail("Disposition invalide.")
  try {
    const { supabase, dashboard, org } = await dashboardContext(dashboardId, { write: true })
    const results = await Promise.all(
      parsed.data.map((w) =>
        supabase
          .from("dashboard_widgets")
          .update({ position: w.position as unknown as J })
          .eq("id", w.id)
          .eq("dashboard_id", dashboard.id)
          .eq("organization_id", org.id)
      )
    )
    const failed = results.find((r) => r.error)
    if (failed?.error) return fail(translateError(failed.error.message))
    refresh(dashboard.project_id, dashboard.id)
    return { ok: true }
  } catch (e) {
    return fail(errorText(e))
  }
}

/** Recalcule tous les éléments avec les filtres globaux choisis (tous rôles). */
export async function computeDashboardAction(dashboardId: string, filters: FilterState): Promise<ActionResult<Record<string, WidgetOutcome>>> {
  try {
    const { supabase, dashboard, org } = await dashboardContext(dashboardId)
    const { data } = await supabase.from("dashboard_widgets").select("id, type, config, position").eq("dashboard_id", dashboard.id).eq("organization_id", org.id)
    const widgets = (data ?? []).map(toWidgetRecord)
    const sources = await loadSources(
      org.id,
      widgets.map((w) => w.config.dataset_id)
    )
    const results = await computeWidgets(widgets, sources, parseSettings(dashboard.filters), cleanFilterState(filters))
    return { ok: true, data: results }
  } catch (e) {
    return fail(errorText(e))
  }
}

// ---------------------------------------------------------------------------
// Partage sécurisé
// ---------------------------------------------------------------------------

export type ShareLinkView = { id: string; token: string; expires_at: string | null; has_password: boolean; revoked: boolean; expired: boolean; created_at: string }

const shareInput = z.object({
  expiresAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date d'expiration invalide.")
    .nullable()
    .optional(),
  password: z.string().max(200, "200 caractères au maximum.").nullable().optional(),
})

export async function createShareLinkAction(dashboardId: string, input: z.input<typeof shareInput>): Promise<ActionResult<ShareLinkView>> {
  const parsed = shareInput.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Paramètres invalides.")
  const { expiresAt, password } = parsed.data
  if (password && password.length < 6) return fail("Le mot de passe doit contenir au moins 6 caractères.", { password: "6 caractères au minimum." })
  try {
    const { supabase, dashboard, org } = await dashboardContext(dashboardId, { write: true })
    let expires: string | null = null
    if (expiresAt) {
      // Fin de journée (heure de Paris approximée en UTC+1).
      const d = new Date(`${expiresAt}T23:59:59+01:00`)
      if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now()) return fail("La date d'expiration doit être dans le futur.", { expiresAt: "Choisissez une date future." })
      expires = d.toISOString()
    }
    const passwordHash = password ? await hashPassword(password) : null
    const { data, error } = await supabase
      .from("share_links")
      .insert({ organization_id: org.id, target_type: "dashboard", target_id: dashboard.id, expires_at: expires, password_hash: passwordHash })
      .select("id, token, expires_at, password_hash, revoked, created_at")
      .single()
    if (error) return fail(translateError(error.message))
    refresh(dashboard.project_id, dashboard.id)
    return {
      ok: true,
      message: "Lien de partage créé.",
      data: { id: data.id, token: data.token, expires_at: data.expires_at, has_password: Boolean(data.password_hash), revoked: data.revoked, expired: false, created_at: data.created_at },
    }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function revokeShareLinkAction(dashboardId: string, linkId: string): Promise<ActionResult> {
  if (!UUID_RE.test(linkId)) return fail("Lien introuvable.")
  try {
    const { supabase, dashboard, org } = await dashboardContext(dashboardId, { write: true })
    const { error } = await supabase
      .from("share_links")
      .update({ revoked: true })
      .eq("id", linkId)
      .eq("target_type", "dashboard")
      .eq("target_id", dashboard.id)
      .eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    refresh(dashboard.project_id, dashboard.id)
    return { ok: true, message: "Lien désactivé : il ne donne plus accès au tableau de bord." }
  } catch (e) {
    return fail(errorText(e))
  }
}
