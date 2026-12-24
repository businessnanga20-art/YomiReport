import "server-only"

import { type DashboardStory, storySchema } from "@/lib/dashboard-story"
import { engineFetch } from "@/lib/engine"
import { UUID_RE, loadSources } from "@/lib/indicators"
import { createAdminClient } from "@/lib/supabase/admin"

type VersionState = { score: number | null; row_count: number | null; anomalies: { code: string; family: string; severity: string; status: string; affected_rows: number; column_names: string[] }[] }

/**
 * Rédige la présentation à partir de faits enregistrés : projet, version importée, audits,
 * corrections. L'appelant a vérifié les droits sur le projet ; tout est filtré par organisation.
 */
export async function draftStory(org: { id: string; name: string; default_currency?: string | null }, projectId: string, datasetId: string): Promise<DashboardStory> {
  if (!UUID_RE.test(datasetId)) throw new Error("Choisissez le jeu de données à présenter.")
  const source = (await loadSources(org.id, [datasetId], projectId)).get(datasetId)
  if (!source) throw new Error("Ce jeu de données n'est pas disponible (supprimé ou pas encore importé).")
  const admin = createAdminClient()
  const [{ data: project }, { data: versions }, { data: columns }, { data: steps }, { data: organization }] = await Promise.all([
    admin.from("projects").select("name, description, domain").eq("id", projectId).eq("organization_id", org.id).maybeSingle(),
    admin.from("dataset_versions").select("id, version_number, row_count, column_count").eq("dataset_id", datasetId).eq("organization_id", org.id).order("version_number"),
    admin.from("columns").select("name, detected_type, semantic_role, is_sensitive, distinct:profile->distinct_count").eq("dataset_version_id", source.versionId).eq("organization_id", org.id).order("position"),
    admin.from("transform_steps").select("operation, params, rows_affected").eq("dataset_id", datasetId).eq("organization_id", org.id).eq("undone", false).order("applied_at").limit(500),
    admin.from("organizations").select("default_currency").eq("id", org.id).maybeSingle(),
  ])

  const list = versions ?? []
  const { data: audits } = list.length
    ? await admin
        .from("audits")
        .select("id, dataset_version_id, quality_score, created_at")
        .eq("organization_id", org.id)
        .eq("status", "termine")
        .in(
          "dataset_version_id",
          list.map((v) => v.id)
        )
        .order("created_at", { ascending: false })
    : { data: [] }

  async function state(versionId: string | undefined): Promise<VersionState | null> {
    const audit = (audits ?? []).find((a) => a.dataset_version_id === versionId)
    if (!audit) return null
    const { data } = await admin
      .from("anomalies")
      .select("code, family, severity, status, affected_rows, column_names")
      .eq("audit_id", audit.id)
      .eq("organization_id", org.id)
      .limit(2000)
    return { score: audit.quality_score === null ? null : Number(audit.quality_score), row_count: list.find((v) => v.id === versionId)?.row_count ?? null, anomalies: data ?? [] }
  }
  // État de départ : la plus ancienne version contrôlée ; état actuel : la version courante.
  const firstAudited = list.find((v) => (audits ?? []).some((a) => a.dataset_version_id === v.id))
  const [first, current] = await Promise.all([state(firstAudited?.id), state(source.versionId)])
  const version = list.find((v) => v.id === source.versionId)

  const brief = await engineFetch<Record<string, unknown>>(
    "/insights/brief",
    {
      organization_id: org.id,
      storage_path: source.storagePath,
      organization_name: org.name.slice(0, 200),
      project: { name: project?.name ?? null, description: project?.description ?? null, domain: project?.domain ?? null },
      dataset: { name: source.datasetName, domain: source.domain, row_count: version?.row_count ?? null, column_count: version?.column_count ?? null },
      columns: (columns ?? []).map((c) => ({ ...c, is_sensitive: Boolean(c.is_sensitive), distinct: typeof c.distinct === "number" ? c.distinct : null })),
      first,
      current,
      steps: (steps ?? []).map((s) => ({ operation: s.operation, params: s.params ?? {}, rows_affected: s.rows_affected })),
      currency: organization?.default_currency ?? null,
    },
    { timeoutMs: 110_000 }
  )
  return storySchema.parse({ ...brief, visible: true, edited: false, version_id: source.versionId })
}
