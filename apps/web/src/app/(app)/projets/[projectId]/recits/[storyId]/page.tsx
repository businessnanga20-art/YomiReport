import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ChevronLeftIcon } from "lucide-react"

import { CommentsButton } from "@/components/comments/comments-button"
import { StoryWorkspace } from "@/components/stories/story-workspace"
import { UUID_RE, projectDatasets } from "@/lib/indicators"
import { getProject } from "@/lib/projects"
import { canEdit } from "@/lib/roles"
import { loadShareLinks } from "@/lib/share-links"
import { computeStory, toStory } from "@/lib/stories"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Récit" }

export default async function StoryPage({ params }: PageProps<"/projets/[projectId]/recits/[storyId]">) {
  const { projectId, storyId } = await params
  if (!UUID_RE.test(storyId)) notFound()
  const { org, role, project } = await getProject(projectId)
  const supabase = await createClient()
  const { data } = await supabase.from("stories").select("id, title, intro, chapters, updated_at").eq("id", storyId).eq("project_id", projectId).eq("organization_id", org.id).maybeSingle()
  if (!data) notFound()
  const editable = canEdit(role) && !project.archived
  const story = toStory(data)
  const sources = await projectDatasets(org.id, projectId)
  const [results, links] = await Promise.all([
    computeStory(org.id, story, new Set(sources.map((s) => s.datasetId)), projectId),
    editable ? loadShareLinks("story", story.id) : Promise.resolve([]),
  ])
  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 py-6 sm:px-8">
      <div className="flex items-center justify-between gap-3">
        <Link href={`/projets/${projectId}/recits`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeftIcon className="size-4" />
          Récits
        </Link>
        <CommentsButton projectId={projectId} target={{ type: "story", id: story.id }} />
      </div>
      <StoryWorkspace
        key={data.updated_at}
        projectId={projectId}
        story={story}
        results={results}
        editable={editable}
        datasets={editable ? sources.map((s) => ({ id: s.datasetId, name: s.datasetName, columns: s.columns })) : []}
        links={links}
      />
    </div>
  )
}
