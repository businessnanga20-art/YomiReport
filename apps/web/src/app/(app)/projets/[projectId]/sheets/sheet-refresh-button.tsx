"use client"

import { useRouter } from "next/navigation"
import { useEffect, useRef, useState, useTransition } from "react"
import { CalendarClockIcon, CalendarOffIcon, ChevronDownIcon, Loader2Icon, RefreshCwIcon } from "lucide-react"
import { toast } from "sonner"

import { useJobs } from "@/components/jobs/use-jobs"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { refreshSheetAction, setSheetAutoAction } from "./sheet-actions"

type SyncResult = { unchanged?: boolean; rows?: number; corrections?: { applied: number; failed: unknown[] } | null }

/** « Actualiser » une feuille Google Sheets, et réglage de l'actualisation quotidienne. */
export function SheetRefreshButton({ projectId, datasetId, auto, disabled }: { projectId: string; datasetId: string; auto: boolean; disabled?: boolean }) {
  const router = useRouter()
  const [jobId, setJobId] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const { jobs } = useJobs(jobId ? [jobId] : [])
  const job = jobId ? jobs[jobId] : undefined
  const finished = job?.status === "termine" || job?.status === "echoue"
  const running = pending || (Boolean(jobId) && !finished)
  const notified = useRef<string | null>(null)

  useEffect(() => {
    if (!job || !finished || notified.current === job.id) return
    notified.current = job.id
    const r = (job.payload?.result ?? {}) as SyncResult
    if (job.status === "echoue") toast.error(job.error ?? "L'actualisation a échoué.")
    else if (r.unchanged) toast.success("La feuille n'a pas changé.")
    else {
      const failed = r.corrections?.failed.length ?? 0
      const done = r.corrections?.applied ? ` ${r.corrections.applied} correction(s) réappliquée(s).` : ""
      if (failed) toast.warning(`Données actualisées.${done} ${failed} correction(s) n'ont pas pu l'être : vérifiez l'onglet Corrections.`)
      else toast.success(`Données actualisées.${done}`)
    }
    router.refresh()
  }, [job, finished, router])

  return (
    <div className="relative z-10 flex items-center">
      <Button
        variant="outline"
        size="sm"
        className="rounded-r-none"
        disabled={disabled || running}
        onClick={() =>
          start(async () => {
            const res = await refreshSheetAction(projectId, datasetId)
            if (res.ok) setJobId(res.data!.jobId)
            else toast.error(res.error)
          })
        }
      >
        {running ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
        {running ? "Actualisation…" : "Actualiser"}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={disabled || pending}
          render={<Button variant="outline" size="icon-sm" className="rounded-l-none border-l-0" aria-label="Réglage de l'actualisation automatique" />}
        >
          <ChevronDownIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuItem
            onClick={() =>
              start(async () => {
                const res = await setSheetAutoAction(projectId, datasetId, !auto)
                if (res.ok) toast.success(res.message)
                else toast.error(res.error)
              })
            }
          >
            {auto ? <CalendarOffIcon /> : <CalendarClockIcon />}
            {auto ? "Arrêter l'actualisation quotidienne" : "Actualiser chaque jour"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
