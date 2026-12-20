"use client"

import { useState, useTransition } from "react"
import { BookMarkedIcon, Loader2Icon, PlayIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { formatDate } from "@/lib/format"
import { deleteRecipeAction, replayRecipeAction } from "../quality-actions"
import { useWorkspaceJobs } from "../workspace-jobs"

export type RecipeSummary = { id: string; name: string; stepCount: number; createdAt: string }

/** Recettes enregistrées du projet (6.5) : rejouées sur la version courante du jeu choisi. */
export function RecipesCard({ projectId, datasetId, recipes }: { projectId: string; datasetId: string; recipes: RecipeSummary[] }) {
  const { track, busy } = useWorkspaceJobs()
  const [items, setItems] = useState(recipes)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  if (items.length === 0) return null

  function replay(r: RecipeSummary) {
    setPendingId(r.id)
    startTransition(async () => {
      const res = await replayRecipeAction(r.id, datasetId)
      setPendingId(null)
      if (!res.ok) return void toast.error(res.error)
      if (res.data) track(res.data.jobId)
      toast.success(`Recette « ${r.name} » en cours d'application : une nouvelle version sera créée.`)
    })
  }

  function remove(r: RecipeSummary) {
    if (!window.confirm(`Supprimer la recette « ${r.name} » ? Les versions déjà créées ne sont pas modifiées.`)) return
    setPendingId(r.id)
    startTransition(async () => {
      const res = await deleteRecipeAction(projectId, r.id)
      setPendingId(null)
      if (!res.ok) return void toast.error(res.error)
      setItems((all) => all.filter((x) => x.id !== r.id))
      toast.success("Recette supprimée.")
    })
  }

  return (
    <section aria-labelledby="recipes-title" className="rounded-xl border bg-card p-5 shadow-soft">
      <h3 id="recipes-title" className="flex items-center gap-2 text-base font-semibold tracking-tight">
        <BookMarkedIcon className="size-4 text-muted-foreground" />
        Recettes enregistrées
      </h3>
      <p className="mt-1 text-sm text-muted-foreground">
        Rejouez une suite de corrections déjà validée sur la version courante de ce jeu de données (même structure de colonnes).
      </p>
      <ul className="mt-4 divide-y">
        {items.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="truncate font-medium">{r.name}</p>
              <p className="text-xs text-muted-foreground">
                {r.stepCount} étape{r.stepCount > 1 ? "s" : ""} · enregistrée le {formatDate(r.createdAt)}
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="h-8" disabled={busy || pendingId !== null} onClick={() => replay(r)}>
                {pendingId === r.id ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
                Rejouer
              </Button>
              <Button variant="ghost" size="icon" className="size-8" aria-label={`Supprimer la recette ${r.name}`} disabled={pendingId !== null} onClick={() => remove(r)}>
                <Trash2Icon />
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
