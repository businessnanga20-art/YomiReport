import "server-only"

import { z } from "zod"

import { ALL_CHART_TYPES } from "@/components/analysis/chart-catalog"
import type { AnalysisResult, ChartType, WidgetConfig, WidgetPosition } from "@/components/analysis/types"
import type { FilterOptions, FilterState, WidgetOutcome, WidgetRecord } from "@/components/dashboards/types"
import { type ColumnMeta, isCategoryColumn, isDateColumn, isScalarPlan } from "@/components/indicators/plan-builder"
import { requireOrg } from "@/lib/auth"
import { EngineError, engineFetch } from "@/lib/engine"
import { type DatasetSourceInfo, UUID_RE } from "@/lib/indicators"
import { checkWritable } from "@/lib/limits"
import { createClient } from "@/lib/supabase/server"

/**
 * Tableaux de bord (section 7.4) : lecture, calcul des éléments avec filtres globaux,
 * disposition sur une grille de 12 colonnes. Partagé par l'application et les pages
 * publiques de partage (sources résolues côté serveur uniquement).
 */

export type DashboardSettings = { dataset_id?: string | null; date_column?: string | null; filter_columns?: string[] }

export const CHART_TYPES: ChartType[] = ALL_CHART_TYPES

export function parseSettings(json: unknown): DashboardSettings {
  const s = (json ?? {}) as Record<string, unknown>
  return {
    dataset_id: typeof s.dataset_id === "string" && UUID_RE.test(s.dataset_id) ? s.dataset_id : null,
    date_column: typeof s.date_column === "string" ? s.date_column : null,
    filter_columns: Array.isArray(s.filter_columns) ? s.filter_columns.filter((c): c is string => typeof c === "string").slice(0, 8) : [],
  }
}

function num(v: unknown, fallback: number) {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback
}

export function toWidgetRecord(row: { id: string; type: string; config: unknown; position: unknown }): WidgetRecord {
  const c = (row.config ?? {}) as Partial<WidgetConfig>
  const p = (row.position ?? {}) as Partial<WidgetPosition>
  const type = (CHART_TYPES.includes(row.type as ChartType) ? row.type : "table") as ChartType
  return {
    id: row.id,
    type,
    config: {
      title: String(c.title ?? "Élément"),
      plan: (c.plan ?? {}) as Record<string, unknown>,
      dataset_id: String(c.dataset_id ?? ""),
      indicator_id: c.indicator_id ?? null,
      format: c.format ?? "nombre",
      unit: c.unit ?? null,
      target: c.target ?? null,
    },
    position: {
      x: Math.max(0, Math.min(11, Math.round(num(p.x, 0)))),
      y: Math.max(0, Math.round(num(p.y, 0))),
      w: Math.max(2, Math.min(12, Math.round(num(p.w, type === "kpi" ? 3 : 6)))),
      h: Math.max(1, Math.min(4, Math.round(num(p.h, type === "kpi" ? 1 : 2)))),
    },
  }
}

export function sortWidgets<T extends { position: WidgetPosition }>(list: T[]): T[] {
  return [...list].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)
}

/** Taille par défaut d'un élément selon son type. */
export function defaultSize(type: ChartType): { w: number; h: number } {
  if (type === "kpi" || type === "gauge") return { w: 3, h: 1 }
  if (type === "table" || type === "pivot") return { w: 12, h: 2 }
  return { w: 6, h: 2 }
}

// ---------------------------------------------------------------------------
// Filtres globaux
// ---------------------------------------------------------------------------

const RELATIVE = [
  "last_7_days",
  "last_30_days",
  "last_90_days",
  "last_12_months",
  "this_month",
  "last_month",
  "this_quarter",
  "last_quarter",
  "this_semester",
  "last_semester",
  "this_year",
  "last_year",
] as const
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const filterStateSchema = z.object({
  period: z
    .object({ relative: z.enum(RELATIVE).nullable().optional(), start: date.nullable().optional(), end: date.nullable().optional() })
    .nullable()
    .optional(),
  values: z.record(z.string().max(200), z.string().max(300)).default({}),
})

export function cleanFilterState(input: unknown): FilterState {
  const parsed = filterStateSchema.safeParse(input)
  if (!parsed.success) return { period: null, values: {} }
  const p = parsed.data.period
  let period: FilterState["period"] = null
  if (p?.relative) period = { relative: p.relative }
  else if (p && (p.start || p.end)) {
    const start = p.start ?? null
    const end = p.end ?? null
    period = start && end && start > end ? { start: end, end: start } : { start, end }
  }
  const values = Object.fromEntries(Object.entries(parsed.data.values).filter(([, v]) => v !== "").slice(0, 20))
  return { period, values }
}

function globals(settings: DashboardSettings, state: FilterState) {
  const filters = Object.entries(state.values)
    .filter(([col]) => (settings.filter_columns ?? []).includes(col))
    .map(([column, value]) => ({ column, op: "eq", value }))
  const period =
    settings.date_column && state.period && (state.period.relative || state.period.start || state.period.end)
      ? state.period.relative
        ? { column: settings.date_column, relative: state.period.relative, anchor: "data" as const }
        : { column: settings.date_column, start: state.period.start ?? null, end: state.period.end ?? null }
      : null
  return { filters, period }
}

function engineError(e: unknown, fallback: string) {
  return e instanceof EngineError ? e.message : fallback
}

/** Calcule chaque élément (avec la variation vs période précédente pour les chiffres clés). */
export async function computeWidgets(
  widgets: WidgetRecord[],
  sources: Map<string, DatasetSourceInfo>,
  settings: DashboardSettings,
  state: FilterState
): Promise<Record<string, WidgetOutcome>> {
  const g = globals(settings, state)
  const entries = await Promise.all(
    widgets.map(async (w): Promise<[string, WidgetOutcome]> => {
      const source = sources.get(w.config.dataset_id)
      if (!source) return [w.id, { ok: false, error: "Le jeu de données de cet élément n'est plus disponible." }]
      const names = new Set(source.columns.map((c) => c.name))
      const filters = g.filters.filter((f) => names.has(f.column))
      const period = g.period && names.has(g.period.column) ? g.period : null
      // « Automatique » : le moteur choisit le graphique au vu du résultat filtré.
      const plan = w.type === "auto" ? { ...w.config.plan, chart: null } : w.config.plan
      const base = { organization_id: source.organizationId, storage_path: source.storagePath }
      if (w.type === "kpi" && isScalarPlan(plan) && !plan.comparison) {
        const ownPeriod = (plan.period as Record<string, unknown> | undefined) ?? period
        if (ownPeriod) {
          try {
            const result = await engineFetch<AnalysisResult>("/analysis/compare", {
              ...base,
              plan,
              mode: "previous_period",
              period_b: ownPeriod,
              filters,
              include_code: false,
            })
            return [w.id, { ok: true, result }]
          } catch {
            /* période précédente incalculable : valeur seule */
          }
        }
      }
      try {
        const result = await engineFetch<AnalysisResult>("/analysis/run", { ...base, plan, filters, period, include_code: false })
        return [w.id, { ok: true, result }]
      } catch (e) {
        return [w.id, { ok: false, error: engineError(e, "Le calcul de cet élément a échoué.") }]
      }
    })
  )
  return Object.fromEntries(entries)
}

/** Valeurs proposées dans les filtres globaux et bornes de la colonne de dates. */
export async function loadFilterOptions(settings: DashboardSettings, sources: Map<string, DatasetSourceInfo>): Promise<FilterOptions> {
  const source = (settings.dataset_id && sources.get(settings.dataset_id)) || [...sources.values()][0]
  const empty: FilterOptions = { dateColumn: null, dateBounds: null, columns: [] }
  if (!source) return empty
  const names = new Set(source.columns.map((c) => c.name))
  const dateColumn = settings.date_column && names.has(settings.date_column) ? settings.date_column : null
  const cols = (settings.filter_columns ?? []).filter((c) => names.has(c)).slice(0, 8)
  if (!cols.length && !dateColumn) return empty
  try {
    const res = await engineFetch<{
      values: Record<string, { values: { value: unknown; count: number }[] }>
      dates: Record<string, { min: string | null; max: string | null }>
    }>("/analysis/values", {
      organization_id: source.organizationId,
      storage_path: source.storagePath,
      columns: cols.length ? cols : [dateColumn],
      date_columns: dateColumn ? [dateColumn] : [],
      limit: 100,
    })
    return {
      dateColumn,
      dateBounds: dateColumn ? res.dates?.[dateColumn] ?? null : null,
      columns: cols.map((c) => ({ column: c, values: (res.values?.[c]?.values ?? []).map((v) => ({ value: String(v.value), count: v.count })) })),
    }
  } catch {
    return { dateColumn, dateBounds: null, columns: cols.map((c) => ({ column: c, values: [] })) }
  }
}

const FILTER_ROLE_PRIORITY = ["region", "sexe", "departement", "categorie", "statut", "produit", "poste", "ville", "pays"]

/** Réglages par défaut : colonne de dates principale et 3 colonnes catégorielles utiles. */
export function defaultSettings(source: DatasetSourceInfo | undefined): DashboardSettings {
  if (!source) return { dataset_id: null, date_column: null, filter_columns: [] }
  const dates = source.columns.filter(isDateColumn)
  const date = dates.find((c) => c.semantic_role === "date") ?? dates[0]
  const cats = source.columns.filter((c: ColumnMeta) => isCategoryColumn(c) && (c.distinct == null || c.distinct <= 60))
  const ranked = [...cats].sort((a, b) => {
    const ra = FILTER_ROLE_PRIORITY.indexOf(a.semantic_role ?? "")
    const rb = FILTER_ROLE_PRIORITY.indexOf(b.semantic_role ?? "")
    return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb)
  })
  return {
    dataset_id: source.datasetId,
    date_column: date?.name ?? null,
    filter_columns: ranked.filter((c) => FILTER_ROLE_PRIORITY.includes(c.semantic_role ?? "")).slice(0, 3).map((c) => c.name),
  }
}

// ---------------------------------------------------------------------------
// Contexte
// ---------------------------------------------------------------------------

/** Tableau de bord de l'organisation courante ; `write` exige les droits d'édition. */
export async function dashboardContext(dashboardId: string, { write = false }: { write?: boolean } = {}) {
  if (!UUID_RE.test(dashboardId)) throw new Error("Tableau de bord introuvable.")
  const ctx = await requireOrg()
  const supabase = await createClient()
  const { data: dashboard } = await supabase
    .from("dashboards")
    .select("id, name, project_id, filters, layout, updated_at")
    .eq("id", dashboardId)
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  if (!dashboard) throw new Error("Tableau de bord introuvable.")
  if (write) {
    if (ctx.role === "viewer") throw new Error("Action réservée aux analystes et administrateurs.")
    const writable = await checkWritable(ctx.org.id)
    if (!writable.ok) throw new Error(writable.message)
    const { data: project } = await supabase.from("projects").select("archived").eq("id", dashboard.project_id).maybeSingle()
    if (project?.archived) throw new Error("Ce projet est archivé : restaurez-le pour le modifier.")
  }
  return { ...ctx, supabase, dashboard }
}
