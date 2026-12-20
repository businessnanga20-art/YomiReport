"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { AlertTriangleIcon, CheckCircle2Icon, Loader2Icon, RefreshCwIcon } from "lucide-react"

import { JobProgress } from "@/components/jobs/job-progress"
import { useJobs } from "@/components/jobs/use-jobs"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Skeleton } from "@/components/ui/skeleton"
import { formatRelative } from "@/lib/format"
import { type KoboSyncInfo, getKoboSyncInfoAction, refreshProjectAction, startKoboSyncAction } from "./kobo-actions"
import { KoboSyncSummary } from "./kobo-sync-summary"

/**
 * « Mettre à jour » un formulaire KoboToolbox : réimporte toutes les réponses,
 * rejoue la recette choisie pour chaque table, puis relance l'audit.
 */
export function KoboUpdateButton({
  datasetId,
  projectId,
  disabled,
  className,
}: {
  datasetId: string
  projectId: string
  disabled?: boolean
  className?: string
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [info, setInfo] = useState<KoboSyncInfo | null>(null)
  const [recipes, setRecipes] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [jobId, setJobId] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const { jobs, done } = useJobs(jobId ? [jobId] : [])
  const job = jobId ? jobs[jobId] : undefined

  const openDialog = () => {
    setOpen(true)
    setInfo(null)
    setError(null)
    setJobId(null)
    startTransition(async () => {
      const res = await getKoboSyncInfoAction(datasetId)
      if (!res.ok) {
        setError(res.error)
        return
      }
      setInfo(res.data!)
      setRecipes(Object.fromEntries(res.data!.tables.map((t) => [t.id, t.recipeId ?? ""])))
    })
  }

  const close = (next: boolean) => {
    if (next) return
    setOpen(false)
    if (jobId) {
      void refreshProjectAction(projectId)
      router.refresh()
    }
  }

  const start = () => {
    setError(null)
    startTransition(async () => {
      const res = await startKoboSyncAction(datasetId, {
        recipes: Object.fromEntries(Object.entries(recipes).map(([id, r]) => [id, r || null])),
      })
      if (!res.ok) {
        setError(res.error)
        return
      }
      setJobId(res.data!.jobId)
    })
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className={className}
        disabled={disabled}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          openDialog()
        }}
      >
        <RefreshCwIcon data-icon="inline-start" />
        Mettre à jour
      </Button>
      <Dialog open={open} onOpenChange={close}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg [&>*]:min-w-0">
          <DialogHeader>
            <DialogTitle>Mettre à jour depuis KoboToolbox</DialogTitle>
            <DialogDescription>
              Toutes les réponses du formulaire sont réimportées (nouvelles et modifiées). Une nouvelle version est créée pour chaque table, la recette choisie est
              rejouée automatiquement, puis l&apos;audit est relancé.
            </DialogDescription>
          </DialogHeader>

          {!info && !error && (
            <div className="space-y-2" aria-busy>
              <Skeleton className="h-5 w-1/2" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          )}

          {info && !jobId && (
            <div className="space-y-4">
              <p className="text-muted-foreground">
                Formulaire « {info.formName} »{info.server ? ` · ${info.server.replace(/^https:\/\//, "")}` : ""}
                {info.syncedAt ? ` · dernière mise à jour ${formatRelative(info.syncedAt)}` : ""}
              </p>
              {!info.connected && (
                <p className="rounded-lg border border-severity-major/30 bg-severity-major/5 p-3 text-severity-major">
                  La connexion KoboToolbox de ce formulaire a été supprimée : reconnectez le compte depuis « Importer depuis KoboToolbox », puis importez de nouveau
                  le formulaire.
                </p>
              )}
              <div className="space-y-3">
                {info.tables.map((t) => (
                  <div key={t.id} className="space-y-1.5">
                    <Label htmlFor={`recipe-${t.id}`}>
                      Recette à rejouer — {t.repeatGroup ? t.name : `${t.name} (table principale)`}
                    </Label>
                    <NativeSelect
                      id={`recipe-${t.id}`}
                      value={recipes[t.id] ?? ""}
                      onChange={(e) => setRecipes((prev) => ({ ...prev, [t.id]: e.target.value }))}
                      disabled={info.recipes.length === 0}
                    >
                      <option value="">{info.recipes.length === 0 ? "Aucune recette enregistrée dans ce projet" : "Aucune recette"}</option>
                      {info.recipes.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                ))}
              </div>
            </div>
          )}

          {jobId && (
            <div className="space-y-3">
              <JobProgress job={job} label={info ? `Mise à jour de « ${info.formName} »` : "Mise à jour"} />
              {done && job?.status === "termine" && (
                <>
                  <p className="flex items-center gap-2 font-medium text-success">
                    <CheckCircle2Icon className="size-4" />
                    Mise à jour terminée. L&apos;audit de qualité est relancé.
                  </p>
                  <KoboSyncSummary result={job.payload.result} />
                </>
              )}
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive" role="alert">
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
              <p>{error}</p>
            </div>
          )}

          <DialogFooter>
            {jobId ? (
              <Button onClick={() => close(false)} variant={done ? "default" : "outline"}>
                {done ? "Fermer" : "Continuer en arrière-plan"}
              </Button>
            ) : (
              <Button onClick={start} disabled={pending || !info || !info.connected}>
                {pending ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
                Mettre à jour maintenant
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
