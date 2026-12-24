"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import type { AnalysisResult } from "@/components/analysis/types"
import type { Direction, IndicatorFormat } from "@/components/indicators/format"
import { buildPlan, isScalarPlan, specError, specSchema } from "@/components/indicators/plan-builder"
import { type ActionResult, fail, translateError } from "@/lib/action-result"
import { EngineError, engineFetch } from "@/lib/engine"
import { checkLimit, incrementUsage } from "@/lib/limits"
import {
  INDICATOR_COLUMNS,
  type IndicatorRecord,
  UUID_RE,
  editorContext,
  errorText,
  insertProposals,
  loadSources,
  proposeFor,
  readerContext,
  toIndicatorRecord,
  validateDefinition,
} from "@/lib/indicators"
import type { Json } from "@/lib/supabase/database.types"
import { createAdminClient } from "@/lib/supabase/admin"

const uuid = z.string().regex(UUID_RE, "Identifiant invalide.")

function refresh(projectId: string) {
  revalidatePath(`/projets/${projectId}/indicateurs`)
  revalidatePath(`/projets/${projectId}/tableaux-de-bord`, "layout")
}

// ---------------------------------------------------------------------------
// Propositions automatiques (7.1 / 7.2)
// ---------------------------------------------------------------------------

export type ProposalItem = {
  key: string
  name: string
  description: string
  theme: string
  domain_label: string
  format: IndicatorFormat
  unit: string | null
  scalar: boolean
  already: boolean
  featured: number | null
}

export async function proposeIndicatorsAction(projectId: string, datasetId: string): Promise<ActionResult<ProposalItem[]>> {
  if (!uuid.safeParse(datasetId).success) return fail("Choisissez un jeu de données.")
  try {
    const ctx = await readerContext(projectId)
    if (ctx.role === "viewer") return fail("Action réservée aux analystes et administrateurs.")
    const source = (await loadSources(ctx.org.id, [datasetId], projectId)).get(datasetId)
    if (!source) return fail("Ce jeu de données n'est pas disponible (supprimé ou pas encore importé).")
    const [proposals, { data: existing }] = await Promise.all([
      proposeFor(source, source.domain ?? ctx.project.domain),
      ctx.supabase.from("indicators").select("definition").eq("project_id", projectId).eq("organization_id", ctx.org.id),
    ])
    const saved = new Set(
      (existing ?? [])
        .map((r) => r.definition as { library_id?: string; dataset_id?: string })
        .filter((d) => d?.dataset_id === datasetId && d.library_id)
        .map((d) => d.library_id as string)
    )
    return {
      ok: true,
      data: proposals.map((p) => ({
        key: p.key,
        name: p.name,
        description: p.description,
        theme: p.theme,
        domain_label: p.domain_label ?? p.domain,
        format: p.format,
        unit: p.unit,
        scalar: isScalarPlan(p.plan),
        already: saved.has(p.key),
        featured: p.featured ?? null,
      })),
    }
  } catch (e) {
    return fail(errorText(e))
  }
}

/**
 * Enregistre les propositions cochées. Le navigateur n'envoie que les clés :
 * les définitions sont recalculées par le moteur côté serveur.
 */
export async function saveProposalsAction(projectId: string, datasetId: string, keys: string[]): Promise<ActionResult<{ ids: string[] }>> {
  const parsed = z.array(z.string().min(1).max(120)).min(1, "Cochez au moins un indicateur.").max(80).safeParse(keys)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Sélection invalide.")
  if (!uuid.safeParse(datasetId).success) return fail("Choisissez un jeu de données.")
  try {
    const ctx = await editorContext(projectId)
    const ids = await insertProposals(ctx, projectId, datasetId, parsed.data)
    refresh(projectId)
    return { ok: true, data: { ids }, message: `${ids.length} indicateur(s) ajouté(s).` }
  } catch (e) {
    return fail(errorText(e))
  }
}

// ---------------------------------------------------------------------------
// Indicateur personnalisé (7.3)
// ---------------------------------------------------------------------------

const optionalNumber = z.number().finite().nullable().optional()

const indicatorInput = z
  .object({
    id: uuid.nullable().optional(),
    name: z.string().trim().min(1, "Donnez un nom à l'indicateur.").max(200, "200 caractères au maximum."),
    dataset_id: uuid,
    spec: specSchema.nullable().optional(),
    /** Plan proposé par l'IA (« Décrire en français ») : revalidé par le moteur avant enregistrement. */
    plan: z.record(z.string(), z.unknown()).nullable().optional(),
    format: z.enum(["nombre", "pourcentage", "monnaie"]),
    unit: z.string().trim().max(40, "40 caractères au maximum.").nullable().optional(),
    target: optionalNumber,
    direction: z.enum(["higher_is_better", "lower_is_better"]),
    green: optionalNumber,
    orange: optionalNumber,
    description: z.string().trim().max(500).nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.green != null && v.orange != null) {
      if (v.direction === "higher_is_better" && v.orange > v.green)
        ctx.addIssue({ code: "custom", path: ["orange"], message: "Le seuil orange doit être inférieur au seuil vert." })
      if (v.direction === "lower_is_better" && v.orange < v.green)
        ctx.addIssue({ code: "custom", path: ["orange"], message: "Le seuil orange doit être supérieur au seuil vert." })
    }
  })
export type IndicatorInput = z.input<typeof indicatorInput>

export async function saveIndicatorAction(projectId: string, input: IndicatorInput): Promise<ActionResult<{ id: string }>> {
  const parsed = indicatorInput.safeParse(input)
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {}
    for (const i of parsed.error.issues) fieldErrors[i.path.join(".")] ??= i.message
    return fail("Certains champs sont à corriger.", fieldErrors)
  }
  const v = parsed.data
  try {
    const ctx = await editorContext(projectId)
    let existing: IndicatorRecord | null = null
    if (v.id) {
      const { data } = await ctx.supabase
        .from("indicators")
        .select(INDICATOR_COLUMNS)
        .eq("id", v.id)
        .eq("project_id", projectId)
        .eq("organization_id", ctx.org.id)
        .maybeSingle()
      if (!data) return fail("Cet indicateur n'existe plus.")
      existing = toIndicatorRecord(data)
    }
    const datasetId = v.spec ? v.dataset_id : existing?.definition.dataset_id ?? v.dataset_id
    const source = (await loadSources(ctx.org.id, [datasetId], projectId)).get(datasetId)
    if (!source) return fail("Ce jeu de données n'est pas disponible (supprimé ou pas encore importé).")
    // Le jeu de données doit appartenir au projet.
    const { data: ds } = await ctx.supabase.from("datasets").select("id").eq("id", datasetId).eq("project_id", projectId).maybeSingle()
    if (!ds) return fail("Ce jeu de données n'appartient pas au projet.")

    let plan: Record<string, unknown>
    if (v.spec) {
      const err = specError(v.spec, source.columns)
      if (err) return fail(err)
      plan = buildPlan(v.spec, v.name, source.columns)
    } else if (v.plan) {
      plan = { ...v.plan, title: v.name }
    } else if (existing) {
      plan = { ...existing.definition.plan, title: v.name }
    } else {
      return fail("Définissez le calcul de l'indicateur.")
    }

    const record: IndicatorRecord = {
      id: v.id ?? "nouvel_indicateur",
      name: v.name,
      domain: existing?.domain ?? ctx.project.domain,
      format: v.format,
      unit: v.unit || null,
      target: v.target ?? null,
      thresholds: { direction: v.direction as Direction, green: v.green ?? null, orange: v.orange ?? null },
      is_auto: existing?.is_auto ?? false,
      definition: {
        plan,
        dataset_id: datasetId,
        library_id: existing?.definition.library_id ?? null,
        description: v.description ?? existing?.definition.description ?? null,
        spec: v.spec ?? existing?.definition.spec ?? null,
      },
      created_at: "",
    }
    const check = await validateDefinition(record, source)
    if (!check.ok) return fail(check.error ?? "Cet indicateur ne peut pas être calculé.")

    const row = {
      name: record.name,
      domain: record.domain,
      format: record.format,
      unit: record.unit,
      target: record.target,
      thresholds: record.thresholds as unknown as NonNullable<Json>,
      definition: record.definition as unknown as NonNullable<Json>,
    }
    if (v.id) {
      const { error } = await ctx.supabase.from("indicators").update(row).eq("id", v.id).eq("organization_id", ctx.org.id)
      if (error) return fail(translateError(error.message))
      refresh(projectId)
      return { ok: true, data: { id: v.id }, message: "Indicateur mis à jour." }
    }
    const { data, error } = await ctx.supabase
      .from("indicators")
      .insert({ ...row, organization_id: ctx.org.id, project_id: projectId, is_auto: false })
      .select("id")
      .single()
    if (error) return fail(translateError(error.message))
    refresh(projectId)
    return { ok: true, data: { id: data.id }, message: "Indicateur créé." }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function deleteIndicatorAction(projectId: string, indicatorId: string): Promise<ActionResult> {
  if (!uuid.safeParse(indicatorId).success) return fail("Indicateur introuvable.")
  try {
    const ctx = await editorContext(projectId)
    const { error } = await ctx.supabase
      .from("indicators")
      .delete()
      .eq("id", indicatorId)
      .eq("project_id", projectId)
      .eq("organization_id", ctx.org.id)
    if (error) return fail(translateError(error.message))
    refresh(projectId)
    return { ok: true, message: "Indicateur supprimé." }
  } catch (e) {
    return fail(errorText(e))
  }
}

// ---------------------------------------------------------------------------
// Comparaisons (7.5)
// ---------------------------------------------------------------------------

export type CompareMode = "month" | "quarter" | "semester" | "year" | "year_over_year" | "periods" | "versions"

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide.")
const compareInput = z.object({
  projectId: uuid,
  datasetId: uuid,
  items: z
    .array(z.object({ kind: z.enum(["indicator", "widget"]), id: uuid }))
    .min(1, "Choisissez au moins un indicateur à comparer.")
    .max(30, "30 éléments au maximum."),
  mode: z.enum(["month", "quarter", "semester", "year", "year_over_year", "periods", "versions"]),
  dateColumn: z.string().max(200).nullable().optional(),
  periodA: z.object({ start: dateStr, end: dateStr }).nullable().optional(),
  periodB: z.object({ start: dateStr, end: dateStr }).nullable().optional(),
  compareVersionId: uuid.nullable().optional(),
})
export type CompareInput = z.input<typeof compareInput>

export type CompareRow = {
  key: string
  name: string
  format: IndicatorFormat
  unit: string | null
  direction: Direction
  ok: boolean
  error?: string
  a?: number | null
  b?: number | null
  diff?: number | null
  pct?: number | null
  /** Résultat complet pour un indicateur désagrégé (comparaison catégorie par catégorie). */
  result?: AnalysisResult
}
export type CompareOutcome = { labelA: string; labelB: string; rows: CompareRow[] }

const RELATIVE_FOR: Record<string, string> = {
  month: "this_month",
  quarter: "this_quarter",
  semester: "this_semester",
  year: "this_year",
  year_over_year: "this_month",
}

function scalarValues(result: AnalysisResult) {
  const row = result.rows[0] ?? {}
  const b = result.columns.find((c) => c.compare === "b")
  if (!b) return {}
  const pick = (k: "a" | "diff" | "pct") => {
    const col = result.columns.find((c) => c.compare === k && c.measure === b.measure)
    const v = col ? row[col.key] : null
    return typeof v === "number" ? v : null
  }
  const bv = row[b.key]
  return { a: pick("a"), b: typeof bv === "number" ? bv : null, diff: pick("diff"), pct: pick("pct") }
}

export async function compareAction(input: CompareInput): Promise<ActionResult<CompareOutcome>> {
  const parsed = compareInput.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Paramètres de comparaison invalides.")
  const v = parsed.data
  try {
    const ctx = await readerContext(v.projectId)
    const { org, supabase } = ctx

    // Éléments à comparer, relus en base (RLS : lecture autorisée à tous les membres).
    type Item = { key: string; name: string; plan: Record<string, unknown>; dataset_id: string; format: IndicatorFormat; unit: string | null; direction: Direction }
    const items: Item[] = []
    const indicatorIds = v.items.filter((i) => i.kind === "indicator").map((i) => i.id)
    const widgetIds = v.items.filter((i) => i.kind === "widget").map((i) => i.id)
    if (indicatorIds.length) {
      const { data } = await supabase.from("indicators").select(INDICATOR_COLUMNS).in("id", indicatorIds).eq("project_id", v.projectId).eq("organization_id", org.id)
      for (const row of data ?? []) {
        const ind = toIndicatorRecord(row)
        items.push({ key: ind.id, name: ind.name, plan: ind.definition.plan, dataset_id: ind.definition.dataset_id, format: ind.format, unit: ind.unit, direction: ind.thresholds.direction ?? "higher_is_better" })
      }
    }
    if (widgetIds.length) {
      const { data: widgets } = await supabase.from("dashboard_widgets").select("id, dashboard_id, config").in("id", widgetIds).eq("organization_id", org.id)
      const dashIds = [...new Set((widgets ?? []).map((w) => w.dashboard_id))]
      const { data: dashes } = dashIds.length
        ? await supabase.from("dashboards").select("id").in("id", dashIds).eq("project_id", v.projectId).eq("organization_id", org.id)
        : { data: [] as { id: string }[] }
      const allowed = new Set((dashes ?? []).map((d) => d.id))
      for (const w of widgets ?? []) {
        if (!allowed.has(w.dashboard_id)) continue
        const c = w.config as { title?: string; plan?: Record<string, unknown>; dataset_id?: string; format?: IndicatorFormat; unit?: string | null }
        if (!c?.plan || !c.dataset_id) continue
        items.push({ key: w.id, name: c.title ?? "Élément", plan: c.plan, dataset_id: c.dataset_id, format: c.format ?? "nombre", unit: c.unit ?? null, direction: "higher_is_better" })
      }
    }
    const scoped = items.filter((i) => i.dataset_id === v.datasetId)
    if (!scoped.length) return fail("Aucun des éléments choisis ne porte sur ce jeu de données.")

    const source = (await loadSources(org.id, [v.datasetId], v.projectId)).get(v.datasetId)
    if (!source) return fail("Ce jeu de données n'est pas disponible (supprimé ou pas encore importé).")

    let mode: "previous_period" | "same_period_last_year" | "periods" | "versions"
    let periodA: Record<string, unknown> | null = null
    let periodB: Record<string, unknown> | null = null
    let comparePath: string | null = null
    let labelA = "Période A"
    let labelB = "Période B"

    if (v.mode === "versions") {
      if (!v.compareVersionId) return fail("Choisissez la version ou le fichier de référence (A).")
      const admin = createAdminClient()
      const { data: version } = await admin
        .from("dataset_versions")
        .select("id, dataset_id, version_number, storage_path")
        .eq("id", v.compareVersionId)
        .eq("organization_id", org.id)
        .maybeSingle()
      const { data: ds } = version
        ? await admin.from("datasets").select("id, name, project_id").eq("id", version.dataset_id).eq("organization_id", org.id).maybeSingle()
        : { data: null }
      if (!version?.storage_path || !ds || ds.project_id !== v.projectId) return fail("La version de référence est introuvable.")
      if (version.id === source.versionId) return fail("Choisissez une version différente de la version actuelle.")
      comparePath = version.storage_path
      mode = "versions"
      labelA = ds.id === source.datasetId ? `Version ${version.version_number}` : `${ds.name} (v${version.version_number})`
      labelB = `${source.datasetName} — version actuelle (v${source.versionNumber})`
    } else {
      const col = v.dateColumn
      if (!col || !source.columns.some((c) => c.name === col)) return fail("Choisissez la colonne de dates à utiliser.")
      if (v.mode === "periods") {
        if (!v.periodA || !v.periodB) return fail("Indiquez les dates de début et de fin des deux périodes.")
        if (v.periodA.start > v.periodA.end || v.periodB.start > v.periodB.end) return fail("Une date de début est après la date de fin.")
        mode = "periods"
        periodA = { column: col, ...v.periodA }
        periodB = { column: col, ...v.periodB }
      } else {
        mode = v.mode === "year_over_year" ? "same_period_last_year" : "previous_period"
        periodB = { column: col, relative: RELATIVE_FOR[v.mode], anchor: "data" }
      }
    }

    const rows: CompareRow[] = await Promise.all(
      scoped.map(async (item): Promise<CompareRow> => {
        const base = { key: item.key, name: item.name, format: item.format, unit: item.unit, direction: item.direction }
        const plan = { ...item.plan }
        delete plan.comparison
        try {
          const result = await engineFetch<AnalysisResult>("/analysis/compare", {
            organization_id: source.organizationId,
            storage_path: source.storagePath,
            plan,
            mode,
            period_a: periodA,
            period_b: periodB,
            compare_storage_path: comparePath,
            filters: [],
            include_code: false,
          })
          const periods = result.periods as { a?: { label?: string }; b?: { label?: string } } | null | undefined
          if (periods?.a?.label) labelA = periods.a.label
          if (periods?.b?.label) labelB = periods.b.label
          if (isScalarPlan(plan)) return { ...base, ok: true, ...scalarValues(result) }
          return { ...base, ok: true, result }
        } catch (e) {
          return { ...base, ok: false, error: e instanceof EngineError ? e.message : "La comparaison a échoué." }
        }
      })
    )
    return { ok: true, data: { labelA, labelB, rows } }
  } catch (e) {
    return fail(errorText(e))
  }
}

// ---------------------------------------------------------------------------
// Indicateur décrit en français (7.3, option IA)
// ---------------------------------------------------------------------------

export type DescribedIndicator = {
  name: string
  format: IndicatorFormat
  unit: string | null
  explanation: string
  plan: Record<string, unknown>
  preview: { summary?: string | null; row_count?: number }
}

/**
 * L'IA propose une définition structurée à partir d'une description en français.
 * Seuls la structure et des statistiques agrégées masquées sont envoyées (moteur).
 * La proposition n'est pas enregistrée : l'utilisateur la vérifie puis l'enregistre.
 */
export async function describeIndicatorAction(projectId: string, datasetId: string, description: string): Promise<ActionResult<DescribedIndicator>> {
  const text = description.trim()
  if (text.length < 3) return fail("Décrivez l'indicateur en quelques mots.")
  if (text.length > 1000) return fail("1 000 caractères au maximum.")
  if (!UUID_RE.test(datasetId)) return fail("Choisissez un jeu de données.")
  try {
    const ctx = await editorContext(projectId)
    const { data: ds } = await ctx.supabase.from("datasets").select("id").eq("id", datasetId).eq("project_id", projectId).maybeSingle()
    if (!ds) return fail("Ce jeu de données n'appartient pas au projet.")
    const source = (await loadSources(ctx.org.id, [datasetId], projectId)).get(datasetId)
    if (!source) return fail("Ce jeu de données n'est pas disponible (supprimé ou pas encore importé).")
    const limit = await checkLimit(ctx.org.id, "ai_questions")
    if (!limit.ok) return fail(limit.message)
    const res = await engineFetch<DescribedIndicator>(
      "/indicators/describe",
      {
        organization_id: ctx.org.id,
        user_id: ctx.user.id,
        version_id: source.versionId,
        storage_path: source.storagePath,
        description: text,
        domain: source.domain ?? ctx.project.domain ?? null,
      },
      { timeoutMs: 120_000 }
    )
    await incrementUsage(ctx.org.id, { ai_questions: 1 })
    return { ok: true, data: res }
  } catch (e) {
    return fail(e instanceof EngineError ? e.message : errorText(e))
  }
}
