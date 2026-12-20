import "server-only"

import type { AnalysisResult } from "@/components/analysis/types"
import { requireOrg } from "@/lib/auth"
import { EngineError, engineFetch } from "@/lib/engine"
import { createClient } from "@/lib/supabase/server"

/**
 * Exécution d'un plan d'analyse sur la version courante (ou demandée) d'un jeu de données
 * de l'organisation courante. Le chemin Storage est relu en base avec les droits de
 * l'utilisateur (RLS) : jamais pris depuis le navigateur.
 *
 * Partagé par les tableaux de bord, les rapports, l'assistant.
 */

export type Filter = { column: string; op: string; value?: unknown }
export type Period = { column: string; start?: string | null; end?: string | null; relative?: string | null }

export type DatasetSource = {
  organizationId: string
  datasetId: string
  datasetName: string
  versionId: string
  storagePath: string
}

const UUID = /^[0-9a-f-]{36}$/i

/** Version courante (ou `versionId`) d'un jeu de données lisible par l'utilisateur. */
export async function resolveDatasetSource(datasetId: string, versionId?: string | null): Promise<DatasetSource | null> {
  if (!UUID.test(datasetId) || (versionId && !UUID.test(versionId))) return null
  const { org } = await requireOrg()
  const supabase = await createClient()
  const { data: dataset } = await supabase
    .from("datasets")
    .select("id, name, current_version_id")
    .eq("id", datasetId)
    .eq("organization_id", org.id)
    .maybeSingle()
  const wanted = versionId || dataset?.current_version_id
  if (!dataset || !wanted) return null
  const { data: version } = await supabase
    .from("dataset_versions")
    .select("id, storage_path")
    .eq("id", wanted)
    .eq("dataset_id", datasetId)
    .maybeSingle()
  if (!version?.storage_path) return null
  return { organizationId: org.id, datasetId, datasetName: dataset.name, versionId: version.id, storagePath: version.storage_path }
}

export type RunOptions = {
  versionId?: string | null
  filters?: Filter[]
  period?: Period | null
  includeCode?: boolean
  /** Comparaison entre deux versions / fichiers : version de référence (A). */
  compareDatasetId?: string | null
  compareVersionId?: string | null
}

export type RunOutcome = { ok: true; result: AnalysisResult; source: DatasetSource } | { ok: false; error: string }

export async function runAnalysis(datasetId: string, plan: Record<string, unknown>, opts: RunOptions = {}): Promise<RunOutcome> {
  const source = await resolveDatasetSource(datasetId, opts.versionId)
  if (!source) return { ok: false, error: "Ce jeu de données n'est pas disponible (supprimé ou pas encore importé)." }
  let comparePath: string | null = null
  if (opts.compareDatasetId || opts.compareVersionId) {
    const other = await resolveDatasetSource(opts.compareDatasetId ?? datasetId, opts.compareVersionId)
    if (!other) return { ok: false, error: "La version de comparaison n'est pas disponible." }
    comparePath = other.storagePath
  }
  try {
    const result = await engineFetch<AnalysisResult>("/analysis/run", {
      organization_id: source.organizationId,
      storage_path: source.storagePath,
      plan,
      compare_storage_path: comparePath,
      include_code: Boolean(opts.includeCode),
      filters: opts.filters ?? [],
      period: opts.period ?? null,
    })
    return { ok: true, result, source }
  } catch (e) {
    return { ok: false, error: e instanceof EngineError ? e.message : "L'analyse a échoué. Réessayez." }
  }
}

/** Comparaison A / B (périodes ou versions) — `POST /analysis/compare`. */
export async function compareAnalysis(
  datasetId: string,
  plan: Record<string, unknown>,
  mode: "previous_period" | "same_period_last_year" | "periods" | "versions",
  opts: RunOptions & { periodA?: Period | null; periodB?: Period | null } = {}
): Promise<RunOutcome> {
  const source = await resolveDatasetSource(datasetId, opts.versionId)
  if (!source) return { ok: false, error: "Ce jeu de données n'est pas disponible (supprimé ou pas encore importé)." }
  let comparePath: string | null = null
  if (mode === "versions") {
    const other = await resolveDatasetSource(opts.compareDatasetId ?? datasetId, opts.compareVersionId)
    if (!other) return { ok: false, error: "Choisissez la version ou le fichier à comparer." }
    comparePath = other.storagePath
  }
  try {
    const result = await engineFetch<AnalysisResult>("/analysis/compare", {
      organization_id: source.organizationId,
      storage_path: source.storagePath,
      plan,
      mode,
      period_a: opts.periodA ?? null,
      period_b: opts.periodB ?? null,
      compare_storage_path: comparePath,
      filters: opts.filters ?? [],
      include_code: Boolean(opts.includeCode),
    })
    return { ok: true, result, source }
  } catch (e) {
    return { ok: false, error: e instanceof EngineError ? e.message : "La comparaison a échoué. Réessayez." }
  }
}
