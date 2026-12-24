"use client"

import { useTransition } from "react"
import { usePathname, useRouter } from "next/navigation"
import { LayoutDashboardIcon } from "lucide-react"

import { EmptyState } from "@/components/ui/empty-state"
import { DashboardGrid } from "./dashboard-grid"
import { GlobalFilters } from "./global-filters"
import { ResultsHeading, StoryBody } from "./story-panel"
import type { DashboardStory } from "@/lib/dashboard-story"
import type { FilterOptions, FilterState, WidgetOutcome, WidgetRecord } from "./types"

/** Paramètres d'adresse des filtres d'un tableau de bord partagé. */
export function filtersToSearch(state: FilterState): string {
  const sp = new URLSearchParams()
  if (state.period?.relative) sp.set("periode", state.period.relative)
  else if (state.period && (state.period.start || state.period.end)) {
    if (state.period.start) sp.set("du", state.period.start)
    if (state.period.end) sp.set("au", state.period.end)
  }
  for (const [col, v] of Object.entries(state.values)) if (v) sp.set(`f.${col}`, v)
  const s = sp.toString()
  return s ? `?${s}` : ""
}

/** Tableau de bord partagé en lecture seule ; les filtres sont recalculés côté serveur. */
export function SharedDashboardView({
  widgets,
  results,
  filterOptions,
  filters,
  story,
}: {
  widgets: WidgetRecord[]
  results: Record<string, WidgetOutcome>
  filterOptions: FilterOptions
  filters: FilterState
  story: DashboardStory | null
}) {
  const router = useRouter()
  const pathname = usePathname()
  const [pending, start] = useTransition()

  return (
    <div className="space-y-4">
      {story?.visible && (
        <>
          <StoryBody story={story} />
          <ResultsHeading />
        </>
      )}
      <GlobalFilters
        options={filterOptions}
        value={filters}
        pending={pending}
        onChange={(next) => start(() => router.replace(`${pathname}${filtersToSearch(next)}`, { scroll: false }))}
      />
      {widgets.length === 0 ? (
        <EmptyState icon={LayoutDashboardIcon} title="Tableau de bord vide" description="Ce tableau de bord ne contient encore aucun élément." />
      ) : (
        <DashboardGrid widgets={widgets} results={results} loading={pending} />
      )}
    </div>
  )
}
