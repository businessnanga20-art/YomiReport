"use client"

import { useRouter } from "next/navigation"
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react"
import { AlertTriangleIcon, CheckCircle2Icon, XIcon } from "lucide-react"

import { JobProgress } from "@/components/jobs/job-progress"
import { type JobState, useJobs } from "@/components/jobs/use-jobs"
import { Button } from "@/components/ui/button"
import { formatNumber } from "@/lib/format"
import type { TransformJobResult } from "@/lib/quality"

type WorkspaceJobsValue = {
  /** Suit un nouveau traitement (correction, audit, recette). */
  track: (jobId: string) => void
  /** Un traitement est en cours : les actions de modification sont suspendues. */
  busy: boolean
}

const WorkspaceJobsContext = createContext<WorkspaceJobsValue>({ track: () => {}, busy: false })

export function useWorkspaceJobs() {
  return useContext(WorkspaceJobsContext)
}

const JOB_LABELS: Record<string, string> = {
  transform: "Application des corrections",
  audit: "Audit de la qualité",
}

function isFinished(job: JobState | undefined) {
  return job?.status === "termine" || job?.status === "echoue"
}

/**
 * Suivi en temps réel des traitements du jeu de données (corrections puis audit relancé).
 * Rafraîchit la page à la fin et affiche le bilan de la dernière correction.
 */
export function WorkspaceJobs({ initialJobIds, children }: { initialJobIds: string[]; children: React.ReactNode }) {
  const router = useRouter()
  const [extraIds, setExtraIds] = useState<string[]>([])
  const [dismissed, setDismissed] = useState<string[]>([])
  const [known, setKnown] = useState<Record<string, JobState>>({})

  // Les audits relancés automatiquement après une correction sont suivis aussi.
  const baseIds = useMemo(() => Array.from(new Set([...initialJobIds, ...extraIds])), [initialJobIds, extraIds])
  const chained = Object.values(known)
    .map((j) => (j.type === "transform" ? (j.payload?.result as TransformJobResult | undefined)?.audit_job_id : undefined))
    .filter((id): id is string => Boolean(id))
  const ids = Array.from(new Set([...baseIds, ...chained]))
  const { jobs } = useJobs(ids)

  // Mémorise les états reçus (pour enchaîner sur l'audit suivant).
  const jobsKey = Object.values(jobs)
    .map((j) => `${j.id}:${j.status}:${j.progress}`)
    .join("|")
  const [lastKey, setLastKey] = useState("")
  if (jobsKey !== lastKey) {
    setLastKey(jobsKey)
    setKnown((prev) => ({ ...prev, ...jobs }))
  }

  const tracked = ids.map((id) => jobs[id])
  const running = tracked.filter((j) => !isFinished(j))
  const busy = ids.length > 0 && running.length > 0
  const allDone = ids.length > 0 && !busy

  const refreshed = useRef<string>("")
  useEffect(() => {
    const key = ids.join(",")
    if (allDone && refreshed.current !== key) {
      refreshed.current = key
      router.refresh()
    }
  }, [allDone, ids, router])

  const lastTransform = [...tracked].reverse().find((j) => j?.type === "transform" && isFinished(j) && !dismissed.includes(j.id))

  const value = useMemo<WorkspaceJobsValue>(
    () => ({ track: (jobId) => setExtraIds((prev) => (prev.includes(jobId) ? prev : [...prev, jobId])), busy }),
    [busy]
  )

  return (
    <WorkspaceJobsContext.Provider value={value}>
      {(running.length > 0 || lastTransform) && (
        <div className="space-y-3">
          {ids
            .filter((id) => !isFinished(jobs[id]))
            .map((id) => (
              <div key={id} className="rounded-xl border bg-card p-4 shadow-soft">
                <JobProgress job={jobs[id]} label={JOB_LABELS[jobs[id]?.type ?? ""] ?? "Traitement en cours"} />
              </div>
            ))}
          {lastTransform && (
            <TransformSummary job={lastTransform} onDismiss={() => setDismissed((d) => [...d, lastTransform.id])} />
          )}
        </div>
      )}
      {children}
    </WorkspaceJobsContext.Provider>
  )
}

function TransformSummary({ job, onDismiss }: { job: JobState; onDismiss: () => void }) {
  const result = job.payload?.result as TransformJobResult | undefined
  if (job.status === "echoue") {
    return (
      <div role="alert" className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
        <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-destructive">La correction n&apos;a pas pu être appliquée</p>
          <p className="mt-0.5 text-muted-foreground">{job.error ?? "Le traitement a échoué. Vos données n'ont pas été modifiées."}</p>
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onDismiss} aria-label="Masquer">
          <XIcon />
        </Button>
      </div>
    )
  }
  const applied = result?.applied ?? []
  const failed = result?.failed ?? []
  return (
    <div className="rounded-xl border border-success/30 bg-success/5 p-4 text-sm" aria-live="polite">
      <div className="flex items-start gap-3">
        <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-success" />
        <div className="min-w-0 flex-1 space-y-2">
          <p className="font-medium">
            {applied.length} correction{applied.length > 1 ? "s" : ""} appliquée{applied.length > 1 ? "s" : ""} — nouvelle version créée
            {failed.length ? `, ${failed.length} étape${failed.length > 1 ? "s" : ""} non applicable${failed.length > 1 ? "s" : ""}` : ""}.
          </p>
          {applied.length > 0 && (
            <ul className="space-y-1 text-muted-foreground">
              {applied.slice(0, 12).map((a) => (
                <li key={a.index} className="flex gap-2">
                  <span className="text-success">✓</span>
                  <span className="min-w-0 flex-1">
                    {a.description}
                    {typeof a.rows_affected === "number" && (
                      <span className="tabular-nums"> · {formatNumber(a.rows_affected)} ligne{a.rows_affected > 1 ? "s" : ""}</span>
                    )}
                    {a.warnings?.length ? <span className="block text-xs text-severity-major">{a.warnings.join(" ")}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {failed.length > 0 && (
            <ul className="space-y-1">
              {failed.map((f) => (
                <li key={`${f.index}-${f.op}`} className="flex gap-2 text-severity-major">
                  <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    Étape {f.index + 1} : {f.reason}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">L&apos;audit est relancé automatiquement sur la nouvelle version.</p>
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onDismiss} aria-label="Masquer le bilan">
          <XIcon />
        </Button>
      </div>
    </div>
  )
}
