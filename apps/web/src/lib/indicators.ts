import "server-only"

import type { AnalysisResult } from "@/components/analysis/types"
import type { Direction, IndicatorFormat, IndicatorStatus } from "@/components/indicators/format"
import type { ColumnMeta, IndicatorSpec } from "@/components/indicators/plan-builder"
import { requireOrg } from "@/lib/auth"
import { EngineError, engineFetch } from "@/lib/engine"
import { checkWritable } from "@/lib/limits"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"
import type { Json } from "@/lib/supabase/database.types"
import { translateError } from "@/lib/action-result"

/**
 * Indicateurs (section 7) : lecture, calcul par le moteur, contexte d'édition.
 *
 * Les lecteurs (viewer) n'ont pas accès aux tables de données de travail (RLS) : les sources
 * (chemin Storage de la version courante) sont relues avec le client service_role, TOUJOURS
 * filtrées sur l'organisation de la session (ou du lien de partage) et sur des identifiants
 * de jeux de données lus en base — jamais fournis par le navigateur.
 */

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type Thresholds = { direction?: Direction; green?: number | null; orange?: number | null }

export type IndicatorDefinitionJson = {
  plan: Record<string, unknown>
  dataset_id: string
  library_id?: string | null
  description?: string | null
  spec?: IndicatorSpec | null
}

export type IndicatorRecord = {
  id: string
  name: string
  domain: string | null
  format: IndicatorFormat
  unit: string | null
  target: number | null
  thresholds: Thresholds
  is_auto: boolean
  definition: IndicatorDefinitionJson
  created_at: string
}

export type IndicatorValue = {
  id: string
  ok: boolean
  error?: string
  kind?: "value" | "table"
  value?: number | null
  previous?: number | null
  diff?: number | null
  pct?: number | null
  periods?: { a?: { label?: string }; b?: { label?: string } } | null
  status?: IndicatorStatus | null
  progress?: number | null
  result?: AnalysisResult
}

export const INDICATOR_COLUMNS = "id, name, domain, format, unit, target, thresholds, is_auto, definition, created_at"

export function toIndicatorRecord(row: Record<string, unknown>): IndicatorRecord {
  const def = (row.definition ?? {}) as Partial<IndicatorDefinitionJson>
  const th = (row.thresholds ?? {}) as Thresholds
  return {
    id: String(row.id),
    name: String(row.name),
    domain: (row.domain as string | null) ?? null,
    format: (["nombre", "pourcentage", "monnaie"].includes(String(row.format)) ? row.format : "nombre") as IndicatorFormat,
    unit: (row.unit as string | null) ?? null,
    target: row.target === null || row.target === undefined ? null : Number(row.target),
    thresholds: {
      direction: th.direction === "lower_is_better" ? "lower_is_better" : "higher_is_better",
      green: typeof th.green === "number" ? th.green : null,
      orange: typeof th.orange === "number" ? th.orange : null,
    },
    is_auto: Boolean(row.is_auto),
    definition: {
      plan: (def.plan ?? {}) as Record<string, unknown>,
      dataset_id: String(def.dataset_id ?? ""),
      library_id: def.library_id ?? null,
      description: def.description ?? null,
      spec: def.spec ?? null,
    },
    created_at: String(row.created_at ?? ""),
  }
}

// ---------------------------------------------------------------------------
// Sources de données (version courante de chaque jeu)
// ---------------------------------------------------------------------------

export type DatasetSourceInfo = {
  organizationId: string
  datasetId: string
  datasetName: string
  domain: string | null
  versionId: string
  versionNumber: number
  storagePath: string
  columns: ColumnMeta[]
}

/**
 * Versions courantes des jeux de données d'UNE organisation (client service_role).
 * `organizationId` provient de la session ou d'un lien de partage vérifié ; seuls les jeux du
 * projet sont lus, pour qu'un contenu ne puisse pas montrer les données d'un projet privé.
 */
export async function loadSources(organizationId: string, datasetIds: string[], projectId: string): Promise<Map<string, DatasetSourceInfo>> {
  const ids = [...new Set(datasetIds.filter((id) => UUID_RE.test(id)))]
  const out = new Map<string, DatasetSourceInfo>()
  if (!ids.length || !UUID_RE.test(organizationId)) return out
  const admin = createAdminClient()
  const { data: datasets } = await admin
    .from("datasets")
    .select("id, name, domain, current_version_id, status")
    .eq("organization_id", organizationId)
    .eq("project_id", projectId)
    .in("id", ids)
  const versionIds = (datasets ?? []).map((d) => d.current_version_id).filter((v): v is string => Boolean(v))
  if (!versionIds.length) return out
  const [{ data: versions }, { data: cols }] = await Promise.all([
    admin.from("dataset_versions").select("id, dataset_id, version_number, storage_path").eq("organization_id", organizationId).in("id", versionIds),
    admin
      .from("columns")
      .select("dataset_version_id, name, position, detected_type, semantic_role, profile->distinct_count")
      .eq("organization_id", organizationId)
      .in("dataset_version_id", versionIds)
      .order("position"),
  ])
  for (const d of datasets ?? []) {
    const v = (versions ?? []).find((x) => x.id === d.current_version_id)
    if (!v?.storage_path) continue
    out.set(d.id, {
      organizationId,
      datasetId: d.id,
      datasetName: d.name,
      domain: d.domain ?? null,
      versionId: v.id,
      versionNumber: v.version_number,
      storagePath: v.storage_path,
      columns: (cols ?? [])
        .filter((c) => c.dataset_version_id === v.id)
        .map((c) => ({
          name: c.name,
          detected_type: c.detected_type,
          semantic_role: c.semantic_role,
          distinct: typeof c.distinct_count === "number" ? c.distinct_count : null,
        })),
    })
  }
  return out
}

/** Jeux de données prêts d'un projet (pour les listes de choix), lus avec le client service_role. */
export async function projectDatasets(organizationId: string, projectId: string) {
  const admin = createAdminClient()
  const { data } = await admin
    .from("datasets")
    .select("id, name, status, current_version_id, row_count")
    .eq("organization_id", organizationId)
    .eq("project_id", projectId)
    .eq("status", "pret")
    .not("current_version_id", "is", null)
    .order("created_at", { ascending: true })
  const list = data ?? []
  const sources = await loadSources(
    organizationId,
    list.map((d) => d.id),
    projectId
  )
  return list
    .map((d) => sources.get(d.id))
    .filter((s): s is DatasetSourceInfo => Boolean(s))
}

/** Versions d'un ensemble de jeux de données (comparaison entre versions / fichiers). */
export async function datasetVersions(organizationId: string, datasetIds: string[]) {
  const ids = datasetIds.filter((id) => UUID_RE.test(id))
  if (!ids.length) return []
  const admin = createAdminClient()
  const { data } = await admin
    .from("dataset_versions")
    .select("id, dataset_id, version_number, note, created_at")
    .eq("organization_id", organizationId)
    .in("dataset_id", ids)
    .order("version_number", { ascending: false })
  return data ?? []
}

// ---------------------------------------------------------------------------
// Calcul
// ---------------------------------------------------------------------------

export function engineThresholds(t: Thresholds): Thresholds | null {
  if (t.green == null && t.orange == null) return null
  return { direction: t.direction ?? "higher_is_better", green: t.green ?? null, orange: t.orange ?? null }
}

export function engineDefinition(ind: IndicatorRecord) {
  return {
    id: ind.id,
    name: ind.name.slice(0, 200),
    plan: ind.definition.plan,
    format: ind.format,
    unit: ind.unit,
    target: ind.target,
    thresholds: engineThresholds(ind.thresholds),
  }
}

export type GlobalFilter = { column: string; op: string; value?: unknown }
export type GlobalPeriod = { column: string; start?: string | null; end?: string | null; relative?: string | null; anchor?: "data" | "today" }

function engineMessage(e: unknown, fallback: string) {
  return e instanceof EngineError ? e.message : fallback
}

/** Calcule des indicateurs (valeur, variation vs période précédente, statut) sur leurs sources. */
export async function computeIndicatorValues(
  indicators: IndicatorRecord[],
  sources: Map<string, DatasetSourceInfo>,
  opts: { filters?: GlobalFilter[]; period?: GlobalPeriod | null } = {}
): Promise<Record<string, IndicatorValue>> {
  const out: Record<string, IndicatorValue> = {}
  const byDataset = new Map<string, IndicatorRecord[]>()
  for (const ind of indicators) {
    const list = byDataset.get(ind.definition.dataset_id) ?? []
    list.push(ind)
    byDataset.set(ind.definition.dataset_id, list)
  }
  await Promise.all(
    [...byDataset.entries()].map(async ([datasetId, list]) => {
      const source = sources.get(datasetId)
      if (!source) {
        for (const ind of list) out[ind.id] = { id: ind.id, ok: false, error: "Le jeu de données de cet indicateur n'est plus disponible." }
        return
      }
      const names = new Set(source.columns.map((c) => c.name))
      const filters = (opts.filters ?? []).filter((f) => names.has(f.column))
      const period = opts.period && names.has(opts.period.column) ? opts.period : null
      for (let i = 0; i < list.length; i += 60) {
        const chunk = list.slice(i, i + 60)
        try {
          const res = await engineFetch<{ results: IndicatorValue[] }>("/indicators/compute", {
            organization_id: source.organizationId,
            storage_path: source.storagePath,
            indicators: chunk.map(engineDefinition),
            filters,
            period,
            compare_previous: true,
          })
          for (const r of res.results) out[r.id] = r
        } catch (e) {
          const error = engineMessage(e, "Le calcul des indicateurs a échoué. Réessayez.")
          for (const ind of chunk) out[ind.id] = { id: ind.id, ok: false, error }
        }
      }
    })
  )
  return out
}

/** Vérifie une définition en la calculant une fois (message du moteur en cas d'erreur). */
export async function validateDefinition(ind: IndicatorRecord, source: DatasetSourceInfo): Promise<IndicatorValue> {
  const values = await computeIndicatorValues([ind], new Map([[source.datasetId, source]]))
  return values[ind.id] ?? { id: ind.id, ok: false, error: "Le calcul a échoué." }
}

// ---------------------------------------------------------------------------
// Contextes
// ---------------------------------------------------------------------------

/** Projet lisible par l'utilisateur (tous rôles), sinon erreur. */
export async function readerContext(projectId: string) {
  if (!UUID_RE.test(projectId)) throw new Error("Projet introuvable.")
  const ctx = await requireOrg()
  const supabase = await createClient()
  const { data: project } = await supabase
    .from("projects")
    .select("id, name, domain, archived")
    .eq("id", projectId)
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  if (!project) throw new Error("Projet introuvable.")
  return { ...ctx, supabase, project }
}

/** Droits d'édition (analyste / administrateur), abonnement actif, projet non archivé. */
export async function editorContext(projectId: string) {
  const ctx = await readerContext(projectId)
  if (ctx.role === "viewer") throw new Error("Action réservée aux analystes et administrateurs.")
  const writable = await checkWritable(ctx.org.id)
  if (!writable.ok) throw new Error(writable.message)
  if (ctx.project.archived) throw new Error("Ce projet est archivé : restaurez-le pour le modifier.")
  return ctx
}

export function errorText(e: unknown): string {
  if (e instanceof EngineError) return e.message
  if (e instanceof Error && /[éèàçùô]|\.$/.test(e.message)) return e.message
  return "Une erreur inattendue s'est produite. Réessayez dans un instant."
}

/** Propositions d'indicateurs du moteur pour les colonnes d'un jeu de données. */
export type Proposal = {
  key: string
  name: string
  description: string
  domain: string
  domain_label?: string
  theme: string
  format: IndicatorFormat
  unit: string | null
  direction: Direction
  plan: Record<string, unknown>
  /** Rang dans la sélection par défaut d'un tableau de bord. */
  featured?: number
}

export async function proposeFor(source: DatasetSourceInfo, domain: string | null): Promise<Proposal[]> {
  const res = await engineFetch<{ indicators: Proposal[] }>("/indicators/propose", {
    organization_id: source.organizationId,
    storage_path: source.storagePath,
    columns: source.columns.slice(0, 500).map((c) => ({
      name: c.name,
      role: c.semantic_role,
      type: c.detected_type,
      distinct: c.distinct ?? null,
    })),
    domain,
  })
  return res.indicators ?? []
}

/** Insère (ou réutilise) les indicateurs de bibliothèque choisis ; renvoie leurs identifiants. */
export async function insertProposals(
  ctx: Awaited<ReturnType<typeof editorContext>>,
  projectId: string,
  datasetId: string,
  keys: string[]
): Promise<string[]> {
  if (!keys.length) return []
  const source = (await loadSources(ctx.org.id, [datasetId], projectId)).get(datasetId)
  if (!source) throw new Error("Ce jeu de données n'est pas disponible (supprimé ou pas encore importé).")
  const proposals = await proposeFor(source, source.domain ?? ctx.project.domain)
  // Ordre du demandeur (évolution, part, classement…), pas celui de la bibliothèque.
  const wanted = proposals.filter((p) => keys.includes(p.key)).sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key))
  if (!wanted.length) throw new Error("Ces indicateurs ne sont plus proposés pour ce jeu de données.")
  const { data: existing } = await ctx.supabase
    .from("indicators")
    .select("id, definition")
    .eq("project_id", projectId)
    .eq("organization_id", ctx.org.id)
  const byKey = new Map<string, string>()
  for (const r of existing ?? []) {
    const d = r.definition as { library_id?: string; dataset_id?: string }
    if (d?.dataset_id === datasetId && d.library_id) byKey.set(d.library_id, r.id)
  }
  const toInsert = wanted.filter((p) => !byKey.has(p.key))
  if (toInsert.length) {
    const { data, error } = await ctx.supabase
      .from("indicators")
      .insert(
        toInsert.map((p) => ({
          organization_id: ctx.org.id,
          project_id: projectId,
          name: p.name.slice(0, 200),
          domain: p.domain,
          definition: { plan: p.plan, dataset_id: datasetId, library_id: p.key, description: p.description } as unknown as NonNullable<Json>,
          format: p.format,
          unit: p.unit ?? (p.format === "monnaie" ? ctx.org.defaultCurrency : null),
          thresholds: { direction: p.direction } as unknown as NonNullable<Json>,
          is_auto: true,
        }))
      )
      .select("id, definition")
    if (error) throw new Error(translateError(error.message))
    for (const r of data ?? []) byKey.set((r.definition as { library_id: string }).library_id, r.id)
  }
  return wanted.map((p) => byKey.get(p.key)).filter((id): id is string => Boolean(id))
}

