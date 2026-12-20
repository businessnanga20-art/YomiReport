import "server-only"

import { createHmac } from "node:crypto"
import { redirect } from "next/navigation"

import { getProject } from "@/lib/projects"
import { engineFetch } from "@/lib/engine"
import { type OperationInfo, type Step, cleanStep } from "@/lib/quality"
import { createClient } from "@/lib/supabase/server"

export type WorkspaceDataset = {
  id: string
  name: string
  status: string
  current_version_id: string | null
  quality_score: number | null
  source_file_name: string | null
  sheet_name: string | null
  row_count: number | null
  column_count: number | null
  domain: string | null
}

export type ActiveJob = { id: string; type: string; status: string; created_at: string }

/**
 * Contexte commun des écrans Audit / Corrections / Historique :
 * projet, jeux de données prêts, jeu sélectionné (?jeu=), version courante,
 * dernier audit de cette version et traitements en cours.
 */
export async function loadWorkspace(projectId: string, datasetParam: string | null) {
  const ctx = await getProject(projectId)
  if (ctx.role === "viewer") redirect(`/projets/${projectId}/tableaux-de-bord`)
  const supabase = await createClient()

  const { data: all } = await supabase
    .from("datasets")
    .select("id, name, status, current_version_id, quality_score, source_file_name, sheet_name, row_count, column_count, domain")
    .eq("project_id", projectId)
    .eq("organization_id", ctx.org.id)
    .order("created_at", { ascending: true })
  const datasets = (all ?? []) as WorkspaceDataset[]
  const ready = datasets.filter((d) => d.status === "pret" && d.current_version_id)
  const dataset = ready.find((d) => d.id === datasetParam) ?? ready[0] ?? null
  const importing = datasets.some((d) => d.status === "import_en_cours")

  if (!dataset) {
    return { ...ctx, supabase, datasets: ready, importing, dataset: null, version: null, audit: null, activeJobs: [] as ActiveJob[] }
  }

  const [{ data: version }, { data: audit }, { data: jobs }] = await Promise.all([
    supabase
      .from("dataset_versions")
      .select("id, version_number, storage_path, row_count, column_count, quality_score, note, created_at, parent_version_id")
      .eq("id", dataset.current_version_id!)
      .eq("organization_id", ctx.org.id)
      .maybeSingle(),
    supabase
      .from("audits")
      .select("id, status, quality_score, dimension_scores, summary, created_at, finished_at")
      .eq("dataset_version_id", dataset.current_version_id!)
      .eq("organization_id", ctx.org.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("jobs")
      .select("id, type, status, created_at")
      .eq("organization_id", ctx.org.id)
      .eq("payload->>dataset_id", dataset.id)
      .in("status", ["en_attente", "en_cours"])
      .in("type", ["audit", "transform"])
      .order("created_at", { ascending: false })
      .limit(5),
  ])

  return {
    ...ctx,
    supabase,
    datasets: ready,
    importing,
    dataset,
    version,
    audit,
    activeJobs: (jobs ?? []) as ActiveJob[],
  }
}

/**
 * Sel de pseudonymisation propre à l'organisation (section 6.2, `hash_column`).
 * Dérivé côté serveur : jamais choisi ni vu dans le navigateur avant application.
 */
export function organizationSalt(organizationId: string): string {
  const secret = process.env.ENGINE_SECRET ?? ""
  return createHmac("sha256", secret || "yomireport").update(`hash-salt:${organizationId}`).digest("hex").slice(0, 32)
}

/** Complète les paramètres fournis par le serveur (sel de hachage). */
export function withServerParams(step: Step, organizationId: string): Step {
  if (step.op === "hash_column" && (typeof step.params.salt !== "string" || step.params.salt.length < 8)) {
    return { op: step.op, params: { ...step.params, salt: organizationSalt(organizationId) } }
  }
  return step
}

/** Versions ancêtres (incluse) d'une version, de la plus récente à la plus ancienne. */
export function ancestry(versions: { id: string; parent_version_id: string | null }[], versionId: string | null): string[] {
  const byId = new Map(versions.map((v) => [v.id, v]))
  const out: string[] = []
  let cur = versionId ? byId.get(versionId) : undefined
  while (cur && !out.includes(cur.id)) {
    out.push(cur.id)
    cur = cur.parent_version_id ? byId.get(cur.parent_version_id) : undefined
  }
  return out
}

/**
 * Étapes appliquées (non annulées) de la version 1 à la version courante, dans l'ordre.
 * L'ordre exact au sein d'une même série vient du traitement qui l'a appliquée.
 */
export async function appliedChain(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: string,
  datasetId: string,
  currentVersionId: string | null
): Promise<Step[]> {
  const [{ data: versions }, { data: steps }, { data: jobs }] = await Promise.all([
    supabase.from("dataset_versions").select("id, parent_version_id, version_number").eq("dataset_id", datasetId).eq("organization_id", orgId),
    supabase
      .from("transform_steps")
      .select("id, operation, params, to_version_id")
      .eq("dataset_id", datasetId)
      .eq("organization_id", orgId)
      .eq("undone", false)
      .order("applied_at", { ascending: true }),
    supabase
      .from("jobs")
      .select("payload")
      .eq("organization_id", orgId)
      .eq("type", "transform")
      .eq("status", "termine")
      .eq("payload->>dataset_id", datasetId),
  ])
  const fromJobs = new Map<string, Step[]>()
  for (const job of jobs ?? []) {
    const p = job.payload as { steps?: Step[]; result?: { version_id?: string; applied?: { index: number }[] } }
    if (!p.result?.version_id || !Array.isArray(p.steps) || !Array.isArray(p.result.applied)) continue
    fromJobs.set(
      p.result.version_id,
      p.result.applied.map((a) => p.steps![a.index]).filter(Boolean).map((s) => cleanStep(s))
    )
  }
  const chain = ancestry(versions ?? [], currentVersionId)
  const number = new Map((versions ?? []).map((v) => [v.id, v.version_number]))
  const ordered = [...chain].sort((a, b) => (number.get(a) ?? 0) - (number.get(b) ?? 0))
  const out: Step[] = []
  for (const versionId of ordered) {
    const rows = (steps ?? []).filter((s) => s.to_version_id === versionId)
    if (!rows.length) continue
    const jobSteps = fromJobs.get(versionId)
    if (jobSteps && jobSteps.length === rows.length) out.push(...jobSteps)
    else out.push(...rows.map((s) => cleanStep({ op: s.operation, params: s.params as Record<string, unknown> })))
  }
  return out
}

/** Catalogue des opérations (le sel de pseudonymisation n'est jamais saisi par l'utilisateur). */
export async function getOperations(): Promise<OperationInfo[]> {
  const ops = await engineFetch<OperationInfo[]>("/transform/operations", {})
  for (const op of ops) {
    if (op.op === "hash_column" && op.params_schema.properties) {
      delete op.params_schema.properties.salt
      op.params_schema.required = (op.params_schema.required ?? []).filter((r) => r !== "salt")
    }
  }
  return ops
}
