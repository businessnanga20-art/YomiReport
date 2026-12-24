"use client"

import { useRouter } from "next/navigation"
import { useEffect, useRef, useState, useTransition } from "react"
import { CheckCircle2Icon, CircleDashedIcon, ClockIcon, Loader2Icon, PauseIcon, PencilIcon, PlayIcon, PlusIcon, Trash2Icon, XCircleIcon } from "lucide-react"
import { toast } from "sonner"

import { deleteAutomationAction, runAutomationAction, setAutomationActiveAction } from "@/app/(app)/projets/[projectId]/taches/actions"
import { useJobs } from "@/components/jobs/use-jobs"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { AutomationEditor, type Draft, newStep } from "./automation-editor"
import { type Automation, type AutomationOptions, type AutomationRun, type StepType, frequencyText, stepLabel } from "./types"

const TEMPLATES: { title: string; text: string; kind: Automation["kind"]; frequency: Automation["frequency"]; steps: StepType[] }[] = [
  { title: "Point hebdomadaire", text: "Actualise la source, contrôle les alertes et envoie les chiffres à l'équipe.", kind: "tache", frequency: "semaine", steps: ["refresh", "alerts", "indicators", "notify"] },
  { title: "Rapport mensuel", text: "Actualise la source, génère le rapport et prévient l'équipe.", kind: "tache", frequency: "mois", steps: ["refresh", "report", "notify"] },
  { title: "Veille quotidienne", text: "Cherche des découvertes et vous les transmet.", kind: "tache", frequency: "jour", steps: ["refresh", "discoveries", "notify"] },
  { title: "Flux vers une base", text: "Source, corrections, puis envoi dans votre base de données.", kind: "flux", frequency: "jour", steps: ["refresh", "recipe", "export"] },
]

const STATUS: Record<AutomationRun["status"], { label: string; variant: "success" | "outline" | "destructive" | "secondary" }> = {
  en_attente: { label: "En attente", variant: "secondary" },
  en_cours: { label: "En cours", variant: "secondary" },
  termine: { label: "Réussie", variant: "success" },
  partiel: { label: "Interrompue", variant: "destructive" },
  echoue: { label: "Échouée", variant: "destructive" },
}

export function AutomationList({ projectId, automations, options, editable }: { projectId: string; automations: Automation[]; options: AutomationOptions; editable: boolean }) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const fromTemplate = (t: (typeof TEMPLATES)[number]) =>
    setDraft({ id: null, kind: t.kind, name: t.title, frequency: t.frequency, run_day: ["semaine", "mois"].includes(t.frequency) ? 1 : null, steps: t.steps.map((s) => newStep(s, options)) })

  return (
    <div className="space-y-6">
      {editable && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {TEMPLATES.map((t) => (
            <button key={t.title} type="button" onClick={() => fromTemplate(t)} className="rounded-xl border bg-card p-4 text-left shadow-soft transition-colors hover:border-foreground/20">
              <span className="font-medium">{t.title}</span>
              <span className="mt-1 block text-sm text-muted-foreground">{t.text}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => setDraft({ id: null, kind: "tache", name: "", frequency: "manuel", run_day: null, steps: [] })}
            className="grid place-items-center rounded-xl border border-dashed p-4 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <span className="flex items-center gap-1.5">
              <PlusIcon className="size-4" />
              Tâche vide
            </span>
          </button>
        </div>
      )}
      {automations.length === 0 ? (
        <EmptyState icon={ClockIcon} title="Aucune tâche" description={editable ? "Partez d'un modèle ci-dessus : vous pourrez changer chaque étape." : "Aucune tâche n'est programmée dans ce projet."} />
      ) : (
        <ul className="space-y-4">
          {automations.map((a) => (
            <AutomationCard key={a.id} projectId={projectId} automation={a} editable={editable} onEdit={() => setDraft(a)} />
          ))}
        </ul>
      )}
      <Dialog open={draft !== null} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl [&>*]:min-w-0">
          {draft && <AutomationEditor projectId={projectId} initial={draft} options={options} close={() => setDraft(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function AutomationCard({ projectId, automation: a, editable, onEdit }: { projectId: string; automation: Automation; editable: boolean; onEdit: () => void }) {
  const router = useRouter()
  const [jobId, setJobId] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const { jobs } = useJobs(jobId ? [jobId] : [])
  const job = jobId ? jobs[jobId] : undefined
  const finished = job?.status === "termine" || job?.status === "echoue"
  const running = pending || (Boolean(jobId) && !finished) || ["en_attente", "en_cours"].includes(a.runs[0]?.status ?? "")
  const seen = useRef<string | null>(null)

  useEffect(() => {
    if (!job || !finished || seen.current === job.id) return
    seen.current = job.id
    const r = (job.payload?.result ?? {}) as { status?: string; error?: string }
    if (r.status === "termine") toast.success(`« ${a.name} » : toutes les étapes ont réussi.`)
    else toast.error(r.error ?? job.error ?? "La tâche a échoué.")
    router.refresh()
  }, [job, finished, router, a.name])

  const act = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) =>
    start(async () => {
      const res = await fn()
      if (res.ok) toast.success(res.message)
      else toast.error(res.error)
    })

  return (
    <li className="rounded-xl border bg-card p-5 shadow-soft">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-center gap-2 font-semibold">
            {a.name}
            {a.kind === "flux" && <Badge variant="data">Flux de données</Badge>}
            {!a.active && <Badge variant="outline">Suspendue</Badge>}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {frequencyText(a)} · {a.steps.map((s) => stepLabel(s.type)).join(" → ")}
          </p>
        </div>
        {editable && (
          <div className="flex gap-1">
            <Button
              variant="outline"
              size="sm"
              disabled={running}
              onClick={() =>
                start(async () => {
                  const res = await runAutomationAction(projectId, a.id)
                  if (res.ok) setJobId(res.data!.jobId)
                  else toast.error(res.error)
                })
              }
            >
              {running ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
              {running ? (job?.step_label ?? "En cours…") : "Lancer"}
            </Button>
            {a.frequency !== "manuel" && (
              <Button variant="ghost" size="icon-sm" disabled={pending} onClick={() => act(() => setAutomationActiveAction(projectId, a.id, !a.active))} aria-label={a.active ? "Suspendre la tâche" : "Réactiver la tâche"}>
                {a.active ? <PauseIcon /> : <ClockIcon />}
              </Button>
            )}
            <Button variant="ghost" size="icon-sm" onClick={onEdit} aria-label="Modifier la tâche">
              <PencilIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={pending}
              onClick={() => window.confirm(`Supprimer la tâche « ${a.name} » et son historique ?`) && act(() => deleteAutomationAction(projectId, a.id))}
              aria-label="Supprimer la tâche"
            >
              <Trash2Icon />
            </Button>
          </div>
        )}
      </div>
      {a.runs.length > 0 && (
        <div className="mt-4 divide-y border-t">
          {a.runs.map((r, i) => (
            <details key={r.id} open={i === 0} className="group py-2.5">
              <summary className="flex cursor-pointer items-center gap-2 text-sm">
                <Badge variant={STATUS[r.status].variant}>{STATUS[r.status].label}</Badge>
                <span>{r.date}</span>
                <span className="text-muted-foreground">{r.trigger === "programme" ? "programmée" : "lancée à la main"}</span>
              </summary>
              <ul className="mt-2 space-y-1.5 text-sm">
                {r.log.map((e, j) => (
                  <li key={j} className="flex gap-2">
                    {e.ok === true ? (
                      <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-success" aria-label="Réussie" />
                    ) : e.ok === false ? (
                      <XCircleIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Échouée" />
                    ) : (
                      <CircleDashedIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Non exécutée" />
                    )}
                    <span>
                      <span className="font-medium">{stepLabel(e.type)}</span> <span className="text-muted-foreground">{e.message}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      )}
    </li>
  )
}
