"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { CheckIcon, GitCompareArrowsIcon, HistoryIcon, LayoutDashboardIcon, Loader2Icon, MoreHorizontalIcon, PencilIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import {
  computeDashboardAction,
  deleteDashboardAction,
  removeWidgetAction,
  renameDashboardAction,
  saveLayoutAction,
  updateWidgetAction,
} from "@/app/(app)/projets/[projectId]/tableaux-de-bord/actions"
import { type CompareDataset, type CompareItem, type CompareVersion, ComparisonPanel } from "@/components/indicators/comparison-panel"
import type { DatasetOption } from "@/components/indicators/indicator-editor"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { AddWidgetDialog, type IndicatorChoice } from "./add-widget-dialog"
import { DashboardGrid } from "./dashboard-grid"
import { GlobalFilters } from "./global-filters"
import { type SettingsValue, SettingsDialog } from "./settings-dialog"
import { ShareDialog, type ShareLinkView } from "@/components/share/share-dialog"
import { EMPTY_FILTERS, type FilterOptions, type FilterState, type WidgetOutcome, type WidgetRecord, packPositions } from "./types"
import { VersionsDialog } from "./versions-dialog"
import { StoryPanel } from "./story-panel"
import type { DashboardStory } from "@/lib/dashboard-story"
import type { WidgetPatch } from "./widget-card"

export function DashboardWorkspace({
  projectId,
  dashboard,
  widgets: initialWidgets,
  initialResults,
  filterOptions,
  story,
  currentVersionId,
  editable,
  indicators,
  datasets,
  settings,
  shareLinks,
  compare,
}: {
  projectId: string
  dashboard: { id: string; name: string }
  widgets: WidgetRecord[]
  initialResults: Record<string, WidgetOutcome>
  filterOptions: FilterOptions
  story: DashboardStory | null
  currentVersionId: string | null
  editable: boolean
  indicators: IndicatorChoice[]
  datasets: DatasetOption[]
  settings: SettingsValue
  shareLinks: ShareLinkView[]
  compare: { datasets: CompareDataset[]; versions: CompareVersion[] }
}) {
  const router = useRouter()
  const [widgets, setWidgets] = useState(initialWidgets)
  const [results, setResults] = useState(initialResults)
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(dashboard.name)
  const [removing, setRemoving] = useState<WidgetRecord | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [computing, startCompute] = useTransition()
  const [saving, startSave] = useTransition()

  function applyFilters(next: FilterState) {
    setFilters(next)
    startCompute(async () => {
      const res = await computeDashboardAction(dashboard.id, next)
      if (!res.ok || !res.data) {
        toast.error(res.ok ? "Le calcul a échoué." : res.error)
        return
      }
      setResults(res.data)
    })
  }

  function persistLayout(list: WidgetRecord[]) {
    startSave(async () => {
      const res = await saveLayoutAction(
        dashboard.id,
        list.map((w) => ({ id: w.id, position: w.position }))
      )
      if (!res.ok) toast.error(res.error)
    })
  }

  function change(id: string, patch: WidgetPatch) {
    if (patch.w !== undefined || patch.h !== undefined) {
      const next = packPositions(widgets.map((w) => (w.id === id ? { ...w, position: { ...w.position, w: patch.w ?? w.position.w, h: patch.h ?? w.position.h } } : w)))
      setWidgets(next)
      persistLayout(next)
      return
    }
    setWidgets((list) => list.map((w) => (w.id === id ? { ...w, type: patch.type ?? w.type, config: { ...w.config, title: patch.title ?? w.config.title } } : w)))
    startSave(async () => {
      const res = await updateWidgetAction(dashboard.id, id, { title: patch.title, type: patch.type })
      if (!res.ok) toast.error(res.error)
    })
  }

  function reorder(fromId: string, toIndex: number) {
    const from = widgets.findIndex((w) => w.id === fromId)
    if (from < 0 || toIndex < 0 || toIndex >= widgets.length || from === toIndex) return
    const list = [...widgets]
    const [moved] = list.splice(from, 1)
    list.splice(toIndex, 0, moved)
    const next = packPositions(list)
    setWidgets(next)
    persistLayout(next)
  }

  function confirmRemove() {
    if (!removing) return
    const id = removing.id
    startSave(async () => {
      const res = await removeWidgetAction(dashboard.id, id)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      const next = packPositions(widgets.filter((w) => w.id !== id))
      setWidgets(next)
      setRemoving(null)
      persistLayout(next)
      toast.success(res.message ?? "Élément retiré.")
    })
  }

  function saveName() {
    const n = name.trim()
    if (!n || n === dashboard.name) return
    startSave(async () => {
      const res = await renameDashboardAction(dashboard.id, n)
      if (!res.ok) toast.error(res.error)
      else router.refresh()
    })
  }

  function deleteDashboard() {
    startSave(async () => {
      const res = await deleteDashboardAction(dashboard.id)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success(res.message ?? "Tableau de bord supprimé.")
      router.push(`/projets/${projectId}/tableaux-de-bord`)
    })
  }

  const compareItems: CompareItem[] = widgets.map((w) => ({
    kind: "widget",
    id: w.id,
    name: w.config.title,
    dataset_id: w.config.dataset_id,
    scalar: !Array.isArray(w.config.plan.dimensions) || (w.config.plan.dimensions as unknown[]).length === 0,
  }))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          {editing ? (
            <Input aria-label="Nom du tableau de bord" className="h-9 max-w-md text-lg font-semibold" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} onBlur={saveName} />
          ) : (
            <h2 className="truncate text-lg font-semibold tracking-tight">{name}</h2>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {saving && <Loader2Icon className="size-4 animate-spin text-muted-foreground" aria-label="Enregistrement…" />}
          {editing ? (
            <>
              <AddWidgetDialog
                dashboardId={dashboard.id}
                indicators={indicators}
                datasets={datasets}
                filters={filters}
                onAdded={(w, outcome) => {
                  setWidgets((list) => [...list, w])
                  setResults((r) => ({ ...r, [w.id]: outcome }))
                }}
              />
              <SettingsDialog dashboardId={dashboard.id} datasets={datasets} value={settings} />
              <Button variant="secondary" className="h-9" onClick={() => setEditing(false)}>
                <CheckIcon data-icon="inline-start" />
                Terminer
              </Button>
            </>
          ) : (
            <>
              {widgets.length > 0 && (
                <Dialog>
                  <DialogTrigger render={<Button variant="outline" className="h-9" />}>
                    <GitCompareArrowsIcon data-icon="inline-start" />
                    Comparer
                  </DialogTrigger>
                  <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
                    <DialogHeader className="sr-only">
                      <DialogTitle>Comparer deux périodes ou deux versions</DialogTitle>
                    </DialogHeader>
                    <ComparisonPanel projectId={projectId} datasets={compare.datasets} items={compareItems} versions={compare.versions} className="border-0 p-0 shadow-none" />
                  </DialogContent>
                </Dialog>
              )}
              {editable && <ShareDialog target={{ type: "dashboard", id: dashboard.id }} links={shareLinks} />}
              {editable && (
                <Button className="h-9" onClick={() => setEditing(true)}>
                  <PencilIcon data-icon="inline-start" />
                  Modifier
                </Button>
              )}
              {editable && (
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Autres actions" />}>
                    <MoreHorizontalIcon />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    <DropdownMenuItem onClick={() => setVersionsOpen(true)}>
                      <HistoryIcon />
                      Versions…
                    </DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onClick={() => setDeleteOpen(true)}>
                      <Trash2Icon />
                      Supprimer le tableau de bord…
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </>
          )}
        </div>
      </div>

      {widgets.length > 0 && !editing && (
        <StoryPanel key={JSON.stringify(story)} dashboardId={dashboard.id} story={story} currentVersionId={currentVersionId} editable={editable} />
      )}

      <GlobalFilters options={filterOptions} value={filters} onChange={applyFilters} pending={computing} />

      {editing && widgets.length > 0 && (
        <p className="text-xs text-muted-foreground">Glissez-déposez les éléments pour les réorganiser, ou utilisez les flèches. Les changements sont enregistrés automatiquement.</p>
      )}

      {widgets.length === 0 ? (
        <EmptyState
          icon={LayoutDashboardIcon}
          title="Ce tableau de bord est vide"
          description={editable ? "Ajoutez des chiffres clés, graphiques et tableaux à partir de vos indicateurs." : "Aucun élément n'a encore été ajouté à ce tableau de bord."}
          action={
            editable &&
            (editing ? (
              <AddWidgetDialog
                dashboardId={dashboard.id}
                indicators={indicators}
                datasets={datasets}
                filters={filters}
                onAdded={(w, outcome) => {
                  setWidgets((list) => [...list, w])
                  setResults((r) => ({ ...r, [w.id]: outcome }))
                }}
              />
            ) : (
              <Button onClick={() => setEditing(true)}>
                <PencilIcon data-icon="inline-start" />
                Modifier le tableau de bord
              </Button>
            ))
          }
        />
      ) : (
        <DashboardGrid
          widgets={widgets}
          results={results}
          loading={computing}
          editing={editing}
          onChange={editing ? change : undefined}
          onRemove={editing ? (id) => setRemoving(widgets.find((w) => w.id === id) ?? null) : undefined}
          onReorder={editing ? reorder : undefined}
        />
      )}

      {editable && <VersionsDialog dashboardId={dashboard.id} open={versionsOpen} onOpenChange={setVersionsOpen} />}

      <Dialog open={Boolean(removing)} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Retirer l&apos;élément ?</DialogTitle>
            <DialogDescription>« {removing?.config.title} » sera retiré du tableau de bord. L&apos;indicateur d&apos;origine éventuel est conservé.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)} disabled={saving}>
              Annuler
            </Button>
            <Button variant="destructive" onClick={confirmRemove} disabled={saving}>
              Retirer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Supprimer le tableau de bord ?</DialogTitle>
            <DialogDescription>« {dashboard.name} » et ses éléments seront supprimés définitivement. Les liens de partage seront désactivés. Les indicateurs du projet sont conservés.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)} disabled={saving}>
              Annuler
            </Button>
            <Button variant="destructive" onClick={deleteDashboard} disabled={saving}>
              {saving && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              Supprimer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
