import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { ArchiveIcon, ChevronLeftIcon, LockIcon } from "lucide-react"

import { PageSkeleton } from "@/components/app-shell/app-shell-skeleton"
import { CommentsButton } from "@/components/comments/comments-button"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { getProject } from "@/lib/projects"
import { canEdit } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"
import { domainLabel } from "@/lib/validation"
import { ProjectMenu } from "../project-menu"
import { Presence } from "./presence"
import { ProjectTabs } from "./project-tabs"

export async function generateMetadata({ params }: LayoutProps<"/projets/[projectId]">): Promise<Metadata> {
  const { projectId } = await params
  const { project } = await getProject(projectId)
  return { title: { default: project.name, template: `%s · ${project.name} · YomiReport` } }
}

async function ProjectHeader({ params }: { params: LayoutProps<"/projets/[projectId]">["params"] }) {
  const { projectId } = await params
  const { project, role } = await getProject(projectId)
  const supabase = await createClient()
  const { count: unreadAlerts } = await supabase
    .from("alert_events")
    .select("id", { count: "exact", head: true })
    .eq("project_id", project.id)
    .is("read_at", null)

  return (
    <div className="space-y-4">
      <Link href="/projets" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeftIcon className="size-4" />
        Projets
      </Link>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{project.name}</h1>
            <Badge variant="data">{domainLabel(project.domain)}</Badge>
            {project.visibility === "prive" && (
              <Badge variant="outline">
                <LockIcon />
                Privé
              </Badge>
            )}
            {project.archived && (
              <Badge variant="outline">
                <ArchiveIcon />
                Archivé
              </Badge>
            )}
          </div>
          {project.description && <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{project.description}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
        <Presence projectId={project.id} />
        <CommentsButton projectId={project.id} target={{ type: "project", id: project.id }} label="Discussion" />
        {canEdit(role) && (
          <ProjectMenu
            project={{ id: project.id, name: project.name, description: project.description ?? "", domain: project.domain }}
            archived={project.archived}
            role={role}
          />
        )}
        </div>
      </div>
      <ProjectTabs projectId={project.id} role={role} unreadAlerts={unreadAlerts ?? 0} />
    </div>
  )
}

function HeaderSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-4 w-20" />
      <Skeleton className="h-8 w-72" />
      <div className="flex gap-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-6 w-24" />
        ))}
      </div>
    </div>
  )
}

export default function ProjectLayout({ children, params }: LayoutProps<"/projets/[projectId]">) {
  return (
    <div>
      <div className="border-b bg-card/40">
        <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-8">
          <Suspense fallback={<HeaderSkeleton />}>
            <ProjectHeader params={params} />
          </Suspense>
        </div>
      </div>
      <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
    </div>
  )
}
