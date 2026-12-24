import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { Suspense } from "react"
import { AlertTriangleIcon, SearchIcon } from "lucide-react"

import { type Insight, InsightCard } from "@/components/insights/insight-card"
import { EmptyState } from "@/components/ui/empty-state"
import { Skeleton } from "@/components/ui/skeleton"
import { engineFetch } from "@/lib/engine"
import { errorText } from "@/lib/indicators"
import { getProject } from "@/lib/projects"
import { canEdit } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"
import { WorkspaceEmpty } from "../workspace-empty"
import { DatasetPicker } from "./dataset-picker"

export const metadata: Metadata = { title: "Découvertes" }
export const maxDuration = 120

type Discovery = { rows: number; excluded: string[]; insights: Insight[]; note: string | null }

export default async function InsightsPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { projectId } = await params
  const { jeu } = await searchParams
  const { org, role, project } = await getProject(projectId)
  if (!canEdit(role)) redirect(`/projets/${projectId}/tableaux-de-bord`)

  const supabase = await createClient()
  const { data } = await supabase
    .from("datasets")
    .select("id, name, status, current_version_id")
    .eq("project_id", projectId)
    .eq("organization_id", org.id)
    .order("created_at", { ascending: true })
  const ready = (data ?? []).filter((d) => d.current_version_id)
  if (!ready.length) {
    return <WorkspaceEmpty projectId={projectId} importing={(data ?? []).some((d) => d.status === "import_en_cours")} what="Les découvertes" />
  }
  const dataset = ready.find((d) => d.id === jeu) ?? ready[0]

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className="text-lg font-semibold tracking-tight">Découvertes</h2>
          <p className="text-sm text-muted-foreground">
            YomiReport cherche pour vous les tendances, les valeurs inhabituelles, les concentrations et les liens nets dans vos données, puis estime la suite.
          </p>
        </div>
        {ready.length > 1 && <DatasetPicker projectId={projectId} datasets={ready.map((d) => ({ id: d.id, name: d.name }))} value={dataset.id} />}
      </div>
      <Suspense key={dataset.current_version_id} fallback={<InsightsSkeleton />}>
        <Insights orgId={org.id} projectId={projectId} datasetId={dataset.id} versionId={dataset.current_version_id!} editable={!project.archived} />
      </Suspense>
    </div>
  )
}

async function discover(orgId: string, versionId: string): Promise<Discovery | { error: string }> {
  const supabase = await createClient()
  const [{ data: version }, { data: columns }] = await Promise.all([
    supabase.from("dataset_versions").select("storage_path").eq("id", versionId).eq("organization_id", orgId).maybeSingle(),
    supabase
      .from("columns")
      .select("name, detected_type, semantic_role, is_sensitive")
      .eq("dataset_version_id", versionId)
      .eq("organization_id", orgId)
      .order("position")
      .limit(500),
  ])
  if (!version?.storage_path) return { error: "Ce jeu de données n'est plus disponible." }
  try {
    return await engineFetch<Discovery>("/insights/discover", { organization_id: orgId, storage_path: version.storage_path, columns: columns ?? [] }, { timeoutMs: 110_000 })
  } catch (e) {
    return { error: errorText(e) }
  }
}

async function Insights({
  orgId,
  projectId,
  datasetId,
  versionId,
  editable,
}: {
  orgId: string
  projectId: string
  datasetId: string
  versionId: string
  editable: boolean
}) {
  const supabase = await createClient()
  const [found, { data: dashboards }, { data: reports }] = await Promise.all([
    discover(orgId, versionId),
    supabase.from("dashboards").select("id, name").eq("project_id", projectId).eq("organization_id", orgId).order("created_at"),
    supabase.from("reports").select("id, name").eq("project_id", projectId).eq("organization_id", orgId).neq("type", "audit").order("created_at"),
  ])
  if ("error" in found) {
    return <EmptyState icon={AlertTriangleIcon} title="L'analyse n'a pas abouti" description={found.error} />
  }
  if (!found.insights.length) {
    return <EmptyState icon={SearchIcon} title="Rien de net à signaler" description={found.note ?? undefined} />
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        {found.insights.map((i) => (
          <InsightCard key={i.id} insight={i} projectId={projectId} datasetId={datasetId} editable={editable} dashboards={dashboards ?? []} reports={reports ?? []} />
        ))}
      </div>
      {found.excluded.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Colonnes personnelles laissées de côté : {found.excluded.slice(0, 8).join(", ")}
          {found.excluded.length > 8 ? `, et ${found.excluded.length - 8} autres` : ""}.
        </p>
      )}
    </div>
  )
}

function InsightsSkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-2" aria-busy="true" aria-label="Recherche de découvertes en cours">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="space-y-3 rounded-xl border bg-card p-5">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-56 w-full" />
        </div>
      ))}
    </div>
  )
}
