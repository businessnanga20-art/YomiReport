import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRightIcon, LayoutDashboardIcon, Share2Icon } from "lucide-react"

import { CreateDashboardDialog, type IndicatorPick } from "@/components/dashboards/create-dashboard-dialog"
import { Badge } from "@/components/ui/badge"
import { EmptyState } from "@/components/ui/empty-state"
import { formatDate } from "@/lib/format"
import { INDICATOR_COLUMNS, projectDatasets, toIndicatorRecord } from "@/lib/indicators"
import { getProject } from "@/lib/projects"
import { canEdit } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Tableaux de bord" }

export default async function DashboardsPage({ params }: PageProps<"/projets/[projectId]/tableaux-de-bord">) {
  const { projectId } = await params
  const { org, role, project } = await getProject(projectId)
  const supabase = await createClient()
  const editable = canEdit(role) && !project.archived

  const { data: dashboards } = await supabase
    .from("dashboards")
    .select("id, name, updated_at, created_at")
    .eq("project_id", projectId)
    .eq("organization_id", org.id)
    .order("updated_at", { ascending: false })
  const ids = (dashboards ?? []).map((d) => d.id)
  const [{ data: widgetRows }, { data: links }, sources, { data: indicatorRows }] = await Promise.all([
    ids.length ? supabase.from("dashboard_widgets").select("dashboard_id, type").in("dashboard_id", ids).eq("organization_id", org.id) : Promise.resolve({ data: [] as { dashboard_id: string; type: string }[] }),
    ids.length && editable
      ? supabase.from("share_links").select("target_id").eq("target_type", "dashboard").eq("revoked", false).in("target_id", ids).eq("organization_id", org.id)
      : Promise.resolve({ data: [] as { target_id: string }[] }),
    editable ? projectDatasets(org.id, projectId) : Promise.resolve([]),
    editable ? supabase.from("indicators").select(INDICATOR_COLUMNS).eq("project_id", projectId).eq("organization_id", org.id).order("created_at") : Promise.resolve({ data: [] }),
  ])
  const count = (id: string) => (widgetRows ?? []).filter((w) => w.dashboard_id === id).length
  const shared = new Set((links ?? []).map((l) => l.target_id))
  const datasets = sources.map((s) => ({ id: s.datasetId, name: s.datasetName }))
  const indicators: IndicatorPick[] = (indicatorRows ?? []).map((r) => {
    const i = toIndicatorRecord(r)
    return { id: i.id, name: i.name, dataset_id: i.definition.dataset_id }
  })

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Tableaux de bord</h2>
          <p className="text-sm text-muted-foreground">Chiffres clés, graphiques et filtres globaux, à consulter ou partager en lecture seule.</p>
        </div>
        {editable && (dashboards ?? []).length > 0 && <CreateDashboardDialog projectId={projectId} datasets={datasets} indicators={indicators} />}
      </div>

      {(dashboards ?? []).length === 0 ? (
        <EmptyState
          icon={LayoutDashboardIcon}
          title="Aucun tableau de bord"
          description={
            editable
              ? datasets.length
                ? "Générez un premier tableau de bord automatiquement à partir des indicateurs pertinents de vos données."
                : "Importez d'abord un fichier dans ce projet pour pouvoir construire un tableau de bord."
              : "Aucun tableau de bord n'a encore été publié dans ce projet."
          }
          action={editable && datasets.length > 0 && <CreateDashboardDialog projectId={projectId} datasets={datasets} indicators={indicators} label="Créer un tableau de bord" />}
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(dashboards ?? []).map((d) => {
            const n = count(d.id)
            return (
              <li key={d.id}>
                <Link
                  href={`/projets/${projectId}/tableaux-de-bord/${d.id}`}
                  className="group flex h-full flex-col rounded-xl border bg-card p-5 shadow-soft transition-colors hover:border-foreground/20 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/40">
                      <LayoutDashboardIcon className="size-4 text-primary" aria-hidden />
                    </div>
                    {shared.has(d.id) && (
                      <Badge variant="data">
                        <Share2Icon />
                        Partagé
                      </Badge>
                    )}
                  </div>
                  <h3 className="mt-4 truncate text-base font-semibold tracking-tight">{d.name}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {n === 0 ? "Aucun élément" : `${n} élément${n > 1 ? "s" : ""}`} · mis à jour le {formatDate(d.updated_at)}
                  </p>
                  <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary">
                    Ouvrir
                    <ArrowRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
