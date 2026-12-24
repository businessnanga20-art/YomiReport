import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { ArchiveIcon, DatabaseIcon, FolderPlusIcon, LockIcon, PlusIcon } from "lucide-react"

import { PageHeader } from "@/components/app-shell/app-shell"
import { PageSkeleton } from "@/components/app-shell/app-shell-skeleton"
import { Badge } from "@/components/ui/badge"
import { EmptyState } from "@/components/ui/empty-state"
import { requireOrg } from "@/lib/auth"
import { formatNumber, formatRelative } from "@/lib/format"
import { canEdit } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"
import { cn } from "@/lib/utils"
import { domainLabel } from "@/lib/validation"
import { NewProjectButton } from "./project-dialog"
import { ProjectMenu } from "./project-menu"
import { ProjectsNotice } from "./projects-notice"

export const metadata: Metadata = { title: "Projets" }

async function ProjectsContent({ searchParams }: { searchParams: PageProps<"/projets">["searchParams"] }) {
  const params = await searchParams
  const { org, role } = await requireOrg()
  const showArchived = params.archives === "1"
  const editable = canEdit(role)

  const supabase = await createClient()
  const { data: projects } = await supabase
    .from("projects")
    .select("id, name, description, domain, archived, visibility, updated_at, datasets ( id, row_count, quality_score )")
    .eq("organization_id", org.id)
    .eq("archived", showArchived)
    .order("updated_at", { ascending: false })

  const { count: archivedCount } = await supabase
    .from("projects")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", org.id)
    .eq("archived", true)

  const list = projects ?? []

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-8">
      <ProjectsNotice params={params} />
      <PageHeader
        title={showArchived ? "Projets archivés" : "Projets"}
        description="Regroupez vos jeux de données, audits, tableaux de bord et rapports par projet."
        actions={
          editable && !showArchived ? (
            <NewProjectButton autoOpen={params.nouveau === "1"}>
              <PlusIcon data-icon="inline-start" />
              Nouveau projet
            </NewProjectButton>
          ) : undefined
        }
      />

      <div className="flex items-center gap-2 text-sm">
        <Link
          href="/projets"
          className={cn(
            "rounded-md px-2.5 py-1 font-medium transition-colors",
            !showArchived ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"
          )}
        >
          Actifs
        </Link>
        <Link
          href="/projets?archives=1"
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors",
            showArchived ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"
          )}
        >
          <ArchiveIcon className="size-3.5" />
          Archivés
          {archivedCount ? <span className="tabular-nums text-muted-foreground">{archivedCount}</span> : null}
        </Link>
      </div>

      {list.length === 0 ? (
        showArchived ? (
          <EmptyState icon={ArchiveIcon} title="Aucun projet archivé" description="Les projets que vous archivez sont rangés ici et peuvent être restaurés à tout moment." />
        ) : (
          <EmptyState
            icon={FolderPlusIcon}
            title="Aucun projet pour l'instant"
            description={
              editable
                ? "Créez votre premier projet, par exemple « Ventes 2026 » ou « Enquête nutrition Kankan », puis importez un fichier pour lancer l'audit."
                : "Votre organisation n'a pas encore de projet. Un analyste ou un administrateur peut en créer un."
            }
            action={
              editable ? (
                <NewProjectButton autoOpen={params.nouveau === "1"}>
                  <PlusIcon data-icon="inline-start" />
                  Créer un projet
                </NewProjectButton>
              ) : undefined
            }
          />
        )
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((p) => {
            const datasets = (p.datasets ?? []) as { id: string; row_count: number | null; quality_score: number | null }[]
            const rows = datasets.reduce((sum, d) => sum + (d.row_count ?? 0), 0)
            const scores = datasets.map((d) => d.quality_score).filter((s): s is number => s !== null)
            const score = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null
            return (
              <li key={p.id} className="group relative flex flex-col rounded-xl border bg-card p-5 shadow-soft transition-shadow hover:shadow-md">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="data">{domainLabel(p.domain)}</Badge>
                    {p.visibility === "prive" && (
                      <Badge variant="outline">
                        <LockIcon />
                        Privé
                      </Badge>
                    )}
                  </div>
                  {editable && (
                    <div className="relative z-10 -mt-1 -mr-2">
                      <ProjectMenu
                        project={{ id: p.id, name: p.name, description: p.description ?? "", domain: p.domain }}
                        archived={p.archived}
                        role={role}
                      />
                    </div>
                  )}
                </div>
                <h2 className="mt-3 line-clamp-1 font-semibold tracking-tight">
                  <Link href={`/projets/${p.id}`} className="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none">
                    {p.name}
                  </Link>
                </h2>
                <p className="mt-1 line-clamp-2 min-h-10 text-sm text-muted-foreground">
                  {p.description || "Aucune description."}
                </p>
                <div className="mt-4 flex items-center gap-4 border-t pt-3 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <DatabaseIcon className="size-3.5" />
                    <span className="tabular-nums">{datasets.length}</span> jeu{datasets.length > 1 ? "x" : ""} de données
                  </span>
                  {rows > 0 && <span className="tabular-nums">{formatNumber(rows)} lignes</span>}
                  {score !== null && <span className="ml-auto font-medium text-foreground tabular-nums">{score}/100</span>}
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground/80">Modifié {formatRelative(p.updated_at)}</p>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export default function ProjectsPage({ searchParams }: PageProps<"/projets">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ProjectsContent searchParams={searchParams} />
    </Suspense>
  )
}
