import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import { ChevronLeftIcon } from "lucide-react"

import { DashboardWorkspace } from "@/components/dashboards/dashboard-workspace"
import { DashboardSkeleton } from "@/components/dashboards/dashboard-skeleton"
import { EMPTY_FILTERS } from "@/components/dashboards/types"
import type { CompareDataset, CompareVersion } from "@/components/indicators/comparison-panel"
import { isDateColumn } from "@/components/indicators/plan-builder"
import { formatDate } from "@/lib/format"
import { computeWidgets, loadFilterOptions, parseSettings, sortWidgets, toWidgetRecord } from "@/lib/dashboards"
import { INDICATOR_COLUMNS, UUID_RE, datasetVersions, loadSources, projectDatasets, toIndicatorRecord } from "@/lib/indicators"
import { getProject } from "@/lib/projects"
import { isExpired } from "@/lib/share"
import { canEdit } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Tableau de bord" }

type Params = PageProps<"/projets/[projectId]/tableaux-de-bord/[dashboardId]">["params"]

export default function DashboardPage({ params }: PageProps<"/projets/[projectId]/tableaux-de-bord/[dashboardId]">) {
  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 py-6 sm:px-8">
      <Suspense fallback={<DashboardSkeleton />}>
        <DashboardContent params={params} />
      </Suspense>
    </div>
  )
}

async function DashboardContent({ params }: { params: Params }) {
  const { projectId, dashboardId } = await params
  if (!UUID_RE.test(dashboardId)) notFound()
  const { org, role, project } = await getProject(projectId)
  const supabase = await createClient()
  const { data: dashboard } = await supabase
    .from("dashboards")
    .select("id, name, filters")
    .eq("id", dashboardId)
    .eq("project_id", projectId)
    .eq("organization_id", org.id)
    .maybeSingle()
  if (!dashboard) notFound()
  const editable = canEdit(role) && !project.archived

  const [{ data: widgetRows }, { data: indicatorRows }, { data: linkRows }, projectSources] = await Promise.all([
    supabase.from("dashboard_widgets").select("id, type, config, position").eq("dashboard_id", dashboard.id).eq("organization_id", org.id),
    editable
      ? supabase.from("indicators").select(INDICATOR_COLUMNS).eq("project_id", projectId).eq("organization_id", org.id).order("created_at")
      : Promise.resolve({ data: [] }),
    editable
      ? supabase
          .from("share_links")
          .select("id, token, expires_at, password_hash, revoked, created_at")
          .eq("target_type", "dashboard")
          .eq("target_id", dashboard.id)
          .eq("organization_id", org.id)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as { id: string; token: string; expires_at: string | null; password_hash: string | null; revoked: boolean; created_at: string }[] }),
    projectDatasets(org.id, projectId),
  ])

  const widgets = sortWidgets((widgetRows ?? []).map(toWidgetRecord))
  const sources = new Map(projectSources.map((s) => [s.datasetId, s]))
  const missing = widgets.map((w) => w.config.dataset_id).filter((id) => !sources.has(id))
  if (missing.length) for (const [id, s] of await loadSources(org.id, missing)) sources.set(id, s)

  const stored = parseSettings(dashboard.filters)
  const settings = { ...stored, dataset_id: stored.dataset_id ?? widgets[0]?.config.dataset_id ?? projectSources[0]?.datasetId ?? null }

  const [results, filterOptions, versions] = await Promise.all([
    computeWidgets(widgets, sources, settings, EMPTY_FILTERS),
    loadFilterOptions(settings, sources),
    datasetVersions(
      org.id,
      projectSources.map((s) => s.datasetId)
    ),
  ])

  const shareLinks = (linkRows ?? []).map((l) => ({
    id: l.id,
    token: l.token,
    expires_at: l.expires_at,
    has_password: Boolean(l.password_hash),
    revoked: l.revoked,
    expired: isExpired(l.expires_at),
    created_at: l.created_at,
  }))
  const nameOf = new Map(projectSources.map((s) => [s.datasetId, s.datasetName]))
  const indicators = (indicatorRows ?? []).map((r) => {
    const i = toIndicatorRecord(r)
    return { id: i.id, name: i.name, datasetName: nameOf.get(i.definition.dataset_id) ?? null }
  })
  const compareDatasets: CompareDataset[] = projectSources.map((s) => ({
    id: s.datasetId,
    name: s.datasetName,
    dateColumns: s.columns.filter(isDateColumn).map((c) => c.name),
    currentVersionId: s.versionId,
  }))
  const compareVersions: CompareVersion[] = versions.map((v) => ({
    id: v.id,
    dataset_id: v.dataset_id,
    label: `${nameOf.get(v.dataset_id) ?? "Fichier"} — version ${v.version_number} (${formatDate(v.created_at)})${v.note ? ` · ${v.note}` : ""}`,
  }))

  return (
    <>
      <Link href={`/projets/${projectId}/tableaux-de-bord`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeftIcon className="size-4" />
        Tableaux de bord
      </Link>
      <DashboardWorkspace
        key={dashboard.id}
        projectId={projectId}
        dashboard={{ id: dashboard.id, name: dashboard.name }}
        widgets={widgets}
        initialResults={results}
        filterOptions={filterOptions}
        editable={editable}
        indicators={indicators}
        datasets={projectSources.map((s) => ({ id: s.datasetId, name: s.datasetName, columns: s.columns }))}
        settings={{ dataset_id: settings.dataset_id ?? null, date_column: stored.date_column ?? null, filter_columns: stored.filter_columns ?? [] }}
        shareLinks={shareLinks}
        compare={{ datasets: compareDatasets, versions: compareVersions }}
      />
    </>
  )
}
