"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { ArrowRightIcon, BookmarkPlusIcon, EyeIcon, InfoIcon, Loader2Icon, ShieldCheckIcon, WandSparklesIcon } from "lucide-react"
import { toast } from "sonner"

import { JobProgress } from "@/components/jobs/job-progress"
import { useJobs } from "@/components/jobs/use-jobs"
import type { MissionView, RecipeStep } from "@/components/assistant/types"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { PreviewResult } from "@/lib/quality"
import { cn } from "@/lib/utils"
import { applyMissionRecipeAction, saveMissionRecipeAction } from "@/app/(app)/projets/[projectId]/assistant/actions"
import { StepPreview } from "@/app/(app)/projets/[projectId]/corrections/step-preview"
import { previewStepAction } from "@/app/(app)/projets/[projectId]/quality-actions"

type Props = {
  mission: MissionView & {
    recipe: { steps: RecipeStep[]; rejected: string[] }
  }
  readOnly: boolean
}

/** Recette de nettoyage proposée : rien n'est appliqué sans la validation de l'utilisateur. */
export function CleaningAnswer({ mission, readOnly }: Props) {
  const { steps, rejected } = mission.recipe
  const [selected, setSelected] = useState<Set<number>>(() => new Set(steps.map((_, i) => i)))
  const [previews, setPreviews] = useState<Record<number, PreviewResult | { error: string } | "loading">>({})
  const [confirm, setConfirm] = useState(false)
  const [saveOpen, setSaveOpen] = useState(false)
  const [recipeName, setRecipeName] = useState(mission.title ?? "Préparation pour l'analyse")
  const [jobId, setJobId] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const { jobs } = useJobs(jobId ? [jobId] : [])
  const job = jobId ? jobs[jobId] : undefined
  const correctionsHref = `/projets/${mission.projectId}/corrections${mission.datasetId ? `?jeu=${mission.datasetId}` : ""}`

  function toggle(i: number) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })
  }

  async function preview(i: number) {
    if (previews[i] && previews[i] !== "loading") {
      setPreviews((p) => {
        const next = { ...p }
        delete next[i]
        return next
      })
      return
    }
    if (!mission.datasetId) return
    setPreviews((p) => ({ ...p, [i]: "loading" }))
    const res = await previewStepAction(mission.datasetId, steps[i].step)
    setPreviews((p) => ({
      ...p,
      [i]: res.ok && res.data ? res.data : { error: res.ok ? "Aperçu indisponible." : res.error },
    }))
  }

  function apply() {
    start(async () => {
      const res = await applyMissionRecipeAction(mission.projectId, mission.id, [...selected])
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setConfirm(false)
      setJobId(res.data?.jobId ?? null)
      toast.success(res.message ?? "Corrections lancées.")
    })
  }

  function save(e: React.FormEvent) {
    e.preventDefault()
    start(async () => {
      const res = await saveMissionRecipeAction(mission.projectId, mission.id, recipeName)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setSaveOpen(false)
      toast.success(res.message ?? "Recette enregistrée.")
    })
  }

  const chosen = steps.filter((_, i) => selected.has(i))

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-brand-accent uppercase">
          <WandSparklesIcon className="size-3.5" aria-hidden />
          Recette de nettoyage proposée
        </p>
        {mission.answer && <p className="text-base leading-relaxed font-medium">{mission.answer}</p>}
        <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
          <InfoIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          Aucune correction n&apos;est appliquée sans votre validation. Décochez les étapes à ignorer, vérifiez l&apos;aperçu avant / après, puis
          appliquez.
        </p>
      </div>

      <ol className="divide-y rounded-lg border">
        {steps.map((s, i) => {
          const pv = previews[i]
          return (
            <li key={i} className="space-y-2 p-3">
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1 size-4 accent-primary"
                  checked={selected.has(i)}
                  onChange={() => toggle(i)}
                  aria-label={`Inclure l'étape ${i + 1}`}
                  disabled={readOnly || !!jobId}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm">
                    <span className="mr-1.5 text-muted-foreground tabular-nums">{i + 1}.</span>
                    {s.description}
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-muted-foreground">{s.step.op}</p>
                </div>
                {s.safe && (
                  <Badge variant="success">
                    <ShieldCheckIcon />
                    Sûre
                  </Badge>
                )}
                <Button variant="ghost" size="xs" onClick={() => preview(i)} disabled={!mission.datasetId}>
                  {pv === "loading" ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <EyeIcon data-icon="inline-start" />}
                  {pv && pv !== "loading" ? "Masquer" : "Aperçu"}
                </Button>
              </div>
              {pv && pv !== "loading" && ("error" in pv ? <p className="text-sm text-destructive">{pv.error}</p> : <StepPreview preview={pv} />)}
            </li>
          )
        })}
      </ol>

      {rejected.length > 0 && (
        <details className="text-sm text-muted-foreground">
          <summary className="cursor-pointer">
            {rejected.length} proposition{rejected.length > 1 ? "s" : ""} écartée{rejected.length > 1 ? "s" : ""} par le moteur
          </summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {rejected.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </details>
      )}

      {jobId && <JobProgress job={job} label="Application des corrections" />}
      {job?.status === "termine" && (
        <p className="text-sm text-success">
          Nouvelle version créée.{" "}
          <Link href={correctionsHref} className="underline underline-offset-3">
            Voir le score et l&apos;historique
          </Link>
        </p>
      )}

      <div className="flex flex-wrap gap-2 border-t pt-4">
        <Button size="sm" onClick={() => setConfirm(true)} disabled={readOnly || !chosen.length || !!jobId}>
          Appliquer {chosen.length} étape{chosen.length > 1 ? "s" : ""}
        </Button>
        <Button variant="outline" size="sm" onClick={() => setSaveOpen(true)} disabled={readOnly}>
          <BookmarkPlusIcon data-icon="inline-start" />
          Enregistrer comme recette
        </Button>
        <Link href={correctionsHref} className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}>
          Revoir dans Corrections
          <ArrowRightIcon data-icon="inline-end" />
        </Link>
      </div>

      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Appliquer la recette ?</DialogTitle>
            <DialogDescription>
              Une nouvelle version des données sera créée (la version actuelle est conservée et restaurable), puis l&apos;audit sera relancé.
            </DialogDescription>
          </DialogHeader>
          <ol className="max-h-64 list-decimal space-y-1 overflow-auto pl-5 text-sm">
            {chosen.map((s, i) => (
              <li key={i}>{s.description}</li>
            ))}
          </ol>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(false)} disabled={pending}>
              Annuler
            </Button>
            <Button onClick={apply} disabled={pending}>
              {pending ? "Lancement…" : "Appliquer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Enregistrer comme recette</DialogTitle>
            <DialogDescription>
              La recette complète pourra être rejouée sur un nouveau fichier de même structure, ou automatiquement lors d&apos;une mise à jour
              KoboToolbox.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={save} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor={`recipe-${mission.id}`}>Nom de la recette</Label>
              <Input id={`recipe-${mission.id}`} value={recipeName} onChange={(e) => setRecipeName(e.target.value)} maxLength={200} required />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSaveOpen(false)} disabled={pending}>
                Annuler
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Enregistrement…" : "Enregistrer"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
