import "server-only"

import Link from "next/link"
import { LinkIcon } from "lucide-react"

import { SharedDashboardView } from "@/components/dashboards/shared-dashboard-view"
import { StoryView } from "@/components/stories/story-view"
import { buttonVariants } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { cleanFilterState, computeWidgets, loadFilterOptions, parseSettings, sortWidgets, toWidgetRecord } from "@/lib/dashboards"
import { parseStory } from "@/lib/dashboard-story"
import { loadSources, projectDatasets } from "@/lib/indicators"
import type { ShareLink } from "@/lib/share"
import { computeStory, toStory } from "@/lib/stories"
import { createAdminClient } from "@/lib/supabase/admin"
import { cn } from "@/lib/utils"

/** Contenus en lecture seule, communs aux liens de partage et aux intégrations sur un autre site. */

export type SearchParams = Record<string, string | string[] | undefined>

function filtersFromSearch(sp: SearchParams) {
  const get = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined)
  const relative = get("periode")
  const start = get("du")
  const end = get("au")
  const values: Record<string, string> = {}
  for (const [k, v] of Object.entries(sp)) if (k.startsWith("f.") && typeof v === "string") values[k.slice(2)] = v
  return cleanFilterState({ period: relative ? { relative } : start || end ? { start: start ?? null, end: end ?? null } : null, values })
}

export async function SharedDashboard({ link, organizationName, searchParams }: { link: ShareLink; organizationName: string; searchParams: SearchParams }) {
  const admin = createAdminClient()
  const { data: dashboard } = await admin
    .from("dashboards")
    .select("id, name, filters, layout, project_id")
    .eq("id", link.target_id)
    .eq("organization_id", link.organization_id)
    .maybeSingle()
  if (!dashboard) return <InvalidShareLink />
  const { data: rows } = await admin
    .from("dashboard_widgets")
    .select("id, type, config, position")
    .eq("dashboard_id", dashboard.id)
    .eq("organization_id", link.organization_id)
  const widgets = sortWidgets((rows ?? []).map(toWidgetRecord))
  const stored = parseSettings(dashboard.filters)
  const settings = { ...stored, dataset_id: stored.dataset_id ?? widgets[0]?.config.dataset_id ?? null }
  const sources = await loadSources(link.organization_id, [...widgets.map((w) => w.config.dataset_id), ...(settings.dataset_id ? [settings.dataset_id] : [])], dashboard.project_id)
  const filters = filtersFromSearch(searchParams)
  const [results, filterOptions] = await Promise.all([computeWidgets(widgets, sources, settings, filters), loadFilterOptions(settings, sources)])

  return (
    <section aria-labelledby="titre-partage" className="space-y-5">
      <div>
        <p className="text-sm text-muted-foreground">{organizationName}</p>
        <h1 id="titre-partage" className="mt-1 text-2xl font-semibold tracking-tight">
          {dashboard.name}
        </h1>
      </div>
      <SharedDashboardView widgets={widgets} results={results} filterOptions={filterOptions} filters={filters} story={parseStory(dashboard.layout)} />
    </section>
  )
}

export async function SharedStory({ link, organizationName }: { link: ShareLink; organizationName: string }) {
  const admin = createAdminClient()
  const { data } = await admin
    .from("stories")
    .select("id, title, intro, chapters, project_id")
    .eq("id", link.target_id)
    .eq("organization_id", link.organization_id)
    .maybeSingle()
  if (!data) return <InvalidShareLink />
  const story = toStory(data)
  // Seuls les jeux de données du projet du récit sont lus.
  const sources = await projectDatasets(link.organization_id, data.project_id)
  const results = await computeStory(link.organization_id, story, new Set(sources.map((s) => s.datasetId)), data.project_id)
  return (
    <section aria-labelledby="titre-partage" className="space-y-4">
      <div>
        <p className="text-sm text-muted-foreground">{organizationName}</p>
        <h1 id="titre-partage" className="mt-1 text-3xl font-semibold tracking-tight">
          {story.title}
        </h1>
      </div>
      <StoryView story={story} results={results} />
    </section>
  )
}

export function InvalidShareLink() {
  return (
    <div className="mx-auto max-w-xl py-10">
      <h1 className="sr-only">Lien de partage invalide ou expiré</h1>
      <EmptyState
        icon={LinkIcon}
        title="Lien de partage invalide ou expiré"
        description="Ce lien n'existe pas, a expiré ou a été désactivé par son propriétaire. Demandez un nouveau lien à la personne qui vous l'a envoyé."
        action={
          <Link href="/" className={cn(buttonVariants({ variant: "outline" }), "h-10 px-4")}>
            Découvrir YomiReport
          </Link>
        }
      />
    </div>
  )
}
