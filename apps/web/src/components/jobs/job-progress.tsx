"use client"

import { CheckCircle2Icon, Loader2Icon, XCircleIcon } from "lucide-react"

import { Progress } from "@/components/ui/progress"
import { cn } from "@/lib/utils"
import type { JobState } from "./use-jobs"

/** Barre de progression d'un traitement, avec l'étape en cours nommée. */
export function JobProgress({ job, label, className }: { job?: JobState; label?: string; className?: string }) {
  const status = job?.status ?? "en_attente"
  const pct = status === "termine" ? 100 : (job?.progress ?? 0)
  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex items-center gap-2 text-sm">
        {status === "termine" ? (
          <CheckCircle2Icon className="size-4 text-success" aria-hidden />
        ) : status === "echoue" ? (
          <XCircleIcon className="size-4 text-destructive" aria-hidden />
        ) : (
          <Loader2Icon className="size-4 animate-spin text-primary" aria-hidden />
        )}
        <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
        <span className="text-xs text-muted-foreground tabular-nums">{pct} %</span>
      </div>
      <Progress value={pct} aria-label={label ?? "Progression"} />
      <p className={cn("text-xs", status === "echoue" ? "text-destructive" : "text-muted-foreground")} aria-live="polite">
        {status === "echoue"
          ? (job?.error ?? "Le traitement a échoué.")
          : status === "en_attente"
            ? (job?.step_label ?? "En attente de démarrage…")
            : (job?.step_label ?? "Traitement en cours…")}
      </p>
    </div>
  )
}
