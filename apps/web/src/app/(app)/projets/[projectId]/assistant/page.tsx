import type { Metadata } from "next"
import Link from "next/link"
import { DatabaseIcon, LockIcon } from "lucide-react"

import { AssistantWorkspace } from "@/components/assistant/assistant-workspace"
import type { DatasetOption } from "@/components/assistant/types"
import { buttonVariants } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { getAiQuota, loadProjectMissions } from "@/lib/assistant"
import { getProject } from "@/lib/projects"
import { canEdit } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"
import { cn } from "@/lib/utils"

export const metadata: Metadata = { title: "Assistant" }

// Une mission (IA + calcul) peut durer jusqu'à une ou deux minutes.
export const maxDuration = 300

export default async function AssistantPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { projectId } = await params
  const sp = await searchParams
  const { org, role, project } = await getProject(projectId)

  if (!canEdit(role)) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-8">
        <EmptyState
          icon={LockIcon}
          title="Assistant réservé aux analystes"
          description="L'assistant interroge les données détaillées du projet : il est accessible aux analystes et aux administrateurs de l'organisation."
        />
      </div>
    )
  }

  const supabase = await createClient()
  const [{ data: datasetRows }, missions, quota, { data: dashboards }, { data: reports }, { data: agents }] = await Promise.all([
    supabase
      .from("datasets")
      .select("id, name, current_version_id, row_count")
      .eq("project_id", projectId)
      .eq("organization_id", org.id)
      .order("created_at", { ascending: true }),
    loadProjectMissions(org.id, projectId),
    getAiQuota(org.id),
    supabase.from("dashboards").select("id, name").eq("project_id", projectId).eq("organization_id", org.id).order("created_at"),
    supabase.from("reports").select("id, name").eq("project_id", projectId).eq("organization_id", org.id).eq("template", false).order("created_at"),
    supabase.from("agents").select("id, name, starters").eq("organization_id", org.id).order("name"),
  ])

  const datasets: DatasetOption[] = (datasetRows ?? [])
    .filter((d) => d.current_version_id)
    .map((d) => ({
      id: d.id,
      name: d.name,
      versionId: d.current_version_id,
      rowCount: d.row_count,
    }))

  if (!datasets.length) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-8">
        <EmptyState
          icon={DatabaseIcon}
          title="Aucune donnée à interroger"
          description="Importez un fichier dans ce projet : l'assistant pourra ensuite répondre à vos questions et préparer vos données."
          action={
            <Link href={`/projets/${projectId}`} className={cn(buttonVariants(), "h-9")}>
              Importer des données
            </Link>
          }
        />
      </div>
    )
  }

  const wanted = typeof sp.jeu === "string" ? sp.jeu : null
  const lastUsed = [...missions].reverse().find((m) => m.datasetId && datasets.some((d) => d.id === m.datasetId))?.datasetId
  const initialDatasetId = datasets.find((d) => d.id === wanted)?.id ?? lastUsed ?? datasets[0].id

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-8">
      <AssistantWorkspace
        projectId={projectId}
        archived={project.archived}
        datasets={datasets}
        initialDatasetId={initialDatasetId}
        initialMissions={missions}
        initialQuota={quota}
        initialQuestion=""
        dashboards={dashboards ?? []}
        reports={reports ?? []}
        agents={agents ?? []}
        initialAgentId={(agents ?? []).find((a) => a.id === sp.agent)?.id ?? null}
      />
    </div>
  )
}
