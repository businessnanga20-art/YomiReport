import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRightIcon, BookOpenIcon } from "lucide-react"

import { CreateStoryDialog } from "@/components/stories/create-story-dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { formatDate } from "@/lib/format"
import { projectDatasets } from "@/lib/indicators"
import { getProject } from "@/lib/projects"
import { canEdit } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Récits" }
export const maxDuration = 120

export default async function StoriesPage({ params }: PageProps<"/projets/[projectId]/recits">) {
  const { projectId } = await params
  const { org, role, project } = await getProject(projectId)
  const editable = canEdit(role) && !project.archived
  const supabase = await createClient()
  const [{ data: stories }, { data: dashboards }, sources] = await Promise.all([
    supabase.from("stories").select("id, title, intro, chapters, updated_at").eq("project_id", projectId).eq("organization_id", org.id).order("updated_at", { ascending: false }),
    supabase.from("dashboards").select("id, name").eq("project_id", projectId).eq("organization_id", org.id).order("created_at"),
    editable ? projectDatasets(org.id, projectId) : Promise.resolve([]),
  ])
  const create = editable && <CreateStoryDialog projectId={projectId} datasets={sources.map((s) => ({ id: s.datasetId, name: s.datasetName }))} dashboards={dashboards ?? []} />

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Récits</h2>
          <p className="text-sm text-muted-foreground">Racontez vos chiffres chapitre par chapitre : le texte défile, le graphique suit, et les valeurs restent à jour.</p>
        </div>
        {(stories ?? []).length > 0 && create}
      </div>
      {!(stories ?? []).length ? (
        <EmptyState
          icon={BookOpenIcon}
          title="Aucun récit"
          description={editable ? "Créez un premier récit à partir de vos découvertes ou d'un tableau de bord." : "Aucun récit n'a encore été publié dans ce projet."}
          action={create}
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(stories ?? []).map((s) => {
            const n = Array.isArray(s.chapters) ? s.chapters.length : 0
            return (
              <li key={s.id}>
                <Link
                  href={`/projets/${projectId}/recits/${s.id}`}
                  className="group flex h-full flex-col rounded-xl border bg-card p-5 shadow-soft transition-colors hover:border-foreground/20 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <h3 className="truncate text-base font-semibold tracking-tight">{s.title}</h3>
                  {s.intro && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{s.intro}</p>}
                  <p className="mt-1 text-sm text-muted-foreground">
                    {n} chapitre{n > 1 ? "s" : ""} · mis à jour le {formatDate(s.updated_at)}
                  </p>
                  <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary">
                    Lire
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
