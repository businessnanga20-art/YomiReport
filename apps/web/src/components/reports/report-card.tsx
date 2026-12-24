"use client"

import { useRouter } from "next/navigation"
import { useEffect, useRef, useState, useTransition } from "react"
import {
  BookmarkIcon,
  BookmarkMinusIcon,
  CalendarRangeIcon,
  DownloadIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  HistoryIcon,
  Loader2Icon,
  MessageSquareTextIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlayIcon,
  PresentationIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"
import { toast } from "sonner"

import { CommentsButton } from "@/components/comments/comments-button"
import { JobProgress } from "@/components/jobs/job-progress"
import { useJobs } from "@/components/jobs/use-jobs"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { formatBytes, formatDateTime } from "@/lib/format"
import { cn } from "@/lib/utils"
import { REPORT_KIND_LABELS, type ReportSummary, periodLabel } from "./types"

const ICONS = { pdf: FileTextIcon, excel: FileSpreadsheetIcon, presentation: PresentationIcon, audit: ShieldCheckIcon }

export function downloadHref(reportId: string, path?: string) {
  return `/api/rapports/${reportId}${path ? `?fichier=${encodeURIComponent(path)}` : ""}`
}

export type ReportCardHandlers = {
  generate: (report: ReportSummary) => Promise<{ jobId?: string; error?: string }>
  edit: (report: ReportSummary) => void
  commentary: (report: ReportSummary) => void
  regenerate: (report: ReportSummary) => void
  toggleTemplate: (report: ReportSummary) => void
  remove: (report: ReportSummary) => void
  removeItem: (report: ReportSummary, itemId: string) => void
}

/** Carte d'un rapport : état, dernière génération, actions, progression en temps réel. */
export function ReportCard({
  projectId,
  report,
  editable,
  datasetName,
  initialJobId,
  trackJobId,
  handlers,
}: {
  projectId: string
  report: ReportSummary
  editable: boolean
  datasetName: string | null
  initialJobId?: string
  /** Identifiant d'une génération lancée depuis un dialogue (regénération). */
  trackJobId?: string
  handlers?: ReportCardHandlers
}) {
  const router = useRouter()
  const [jobId, setJobId] = useState<string | null>(initialJobId ?? null)
  const [tracked, setTracked] = useState<string | undefined>(trackJobId)
  const [localError, setLocalError] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const { jobs } = useJobs(jobId ? [jobId] : [])
  const job = jobId ? jobs[jobId] : undefined
  const finished = job?.status === "termine" || job?.status === "echoue"
  const notified = useRef<string | null>(null)

  // Génération lancée depuis le dialogue « Regénérer » : suivie par cette carte.
  if (trackJobId && trackJobId !== tracked) {
    setTracked(trackJobId)
    setJobId(trackJobId)
    setLocalError(null)
  }

  useEffect(() => {
    if (!job || !finished || notified.current === job.id) return
    notified.current = job.id
    if (job.status === "termine") {
      const path = (job.payload?.result as { file_path?: string } | undefined)?.file_path
      toast.success(`« ${report.name} » est prêt.`, {
        action: { label: "Télécharger", onClick: () => window.location.assign(downloadHref(report.id, path)) },
      })
    }
    router.refresh()
  }, [job, finished, report.id, report.name, router])

  const failure =
    localError ?? (job?.status === "echoue" && dismissed !== job.id ? (job.error ?? "La génération a échoué.") : null)
  const setFailure = (value: string | null) => {
    setLocalError(value)
    if (value === null && job) setDismissed(job.id)
  }

  const Icon = ICONS[report.type]
  const c = report.config
  const history = c.history ?? []
  const items = c.items ?? []
  const running = Boolean(jobId) && !finished
  const meta = [
    datasetName ?? (report.type === "audit" ? "Jeu de données manquant" : null),
    report.type !== "audit" ? periodLabel(c.period) : null,
    report.type !== "audit" && c.indicator_ids?.length ? `${c.indicator_ids.length} indicateur${c.indicator_ids.length > 1 ? "s" : ""}` : null,
    report.type !== "audit" && c.dashboard_id ? "1 tableau de bord" : null,
    report.type !== "audit" && items.length ? `${items.length} analyse${items.length > 1 ? "s" : ""}` : null,
  ].filter(Boolean)

  const generate = () =>
    startTransition(async () => {
      if (!handlers) return
      setFailure(null)
      const res = await handlers.generate(report)
      if (res.error) setFailure(res.error)
      else if (res.jobId) setJobId(res.jobId)
    })

  return (
    <article id={`rapport-${report.id}`} className="scroll-mt-24 rounded-xl border bg-card p-5 shadow-soft" aria-label={report.name}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="flex min-w-0 flex-1 gap-3">
          <span
            className={cn(
              "flex size-10 shrink-0 items-center justify-center rounded-lg",
              report.type === "excel" ? "bg-success/10 text-success" : report.type === "presentation" ? "bg-severity-major/10 text-severity-major" : report.type === "audit" ? "bg-brand-accent/10 text-brand-accent" : "bg-primary/10 text-primary"
            )}
            aria-hidden
          >
            <Icon className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate font-semibold tracking-tight">{report.name}</h3>
              <Badge variant="outline">{REPORT_KIND_LABELS[report.type]}</Badge>
              {report.template && (
                <Badge variant="data">
                  <BookmarkIcon />
                  Modèle
                </Badge>
              )}
            </div>
            {meta.length > 0 && <p className="mt-1 truncate text-sm text-muted-foreground">{meta.join(" · ")}</p>}
            <p className="mt-1 text-xs text-muted-foreground">
              {report.generatedAt ? (
                <>
                  Dernière génération le {formatDateTime(report.generatedAt)}
                  {history[0]?.period_label ? ` · ${history[0].period_label}` : ""}
                </>
              ) : (
                "Jamais généré"
              )}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <CommentsButton projectId={projectId} target={{ type: "report", id: report.id }} label={`Commentaires de ${report.name}`} compact />
          {report.lastFilePath && (
            <a href={downloadHref(report.id)} className={cn(buttonVariants({ variant: "outline" }), "h-9")}>
              <DownloadIcon data-icon="inline-start" />
              Télécharger
            </a>
          )}
          {editable && handlers && (
            <>
              <Button className="h-9" onClick={generate} disabled={pending || running}>
                {pending || running ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : report.generatedAt ? <RefreshCwIcon data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
                {running ? "Génération…" : report.generatedAt ? "Regénérer" : "Générer"}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Actions du rapport ${report.name}`} />}>
                  <MoreHorizontalIcon />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <DropdownMenuItem onClick={() => handlers.edit(report)}>
                    <PencilIcon />
                    Modifier le rapport
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handlers.commentary(report)}>
                    <MessageSquareTextIcon />
                    Relire les commentaires
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handlers.regenerate(report)} disabled={running}>
                    <CalendarRangeIcon />
                    Regénérer sur une autre période…
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handlers.toggleTemplate(report)}>
                    {report.template ? <BookmarkMinusIcon /> : <BookmarkIcon />}
                    {report.template ? "Retirer des modèles" : "Enregistrer comme modèle"}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={() => handlers.remove(report)}>
                    <Trash2Icon />
                    Supprimer…
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>
      </div>

      {running && (
        <div className="mt-4 rounded-lg border bg-muted/20 p-3">
          <JobProgress job={job} label={`Génération du rapport ${REPORT_KIND_LABELS[report.type]}`} />
        </div>
      )}
      {failure && !running && (
        <div role="alert" className="mt-4 flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
          <span className="min-w-0 flex-1">{failure}</span>
          <Button variant="ghost" size="icon-sm" onClick={() => setFailure(null)} aria-label="Masquer le message">
            <XIcon />
          </Button>
        </div>
      )}

      {editable && handlers && items.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-1.5" aria-label="Analyses ajoutées au rapport">
          {items.map((i) => (
            <li key={i.id} className="inline-flex max-w-full items-center gap-1 rounded-md border bg-muted/30 py-0.5 pr-0.5 pl-2 text-xs">
              <span className="truncate">{i.title}</span>
              <Button
                variant="ghost"
                size="icon-xs"
                className="size-5"
                aria-label={`Retirer « ${i.title} » du rapport`}
                onClick={() => handlers.removeItem(report, i.id)}
              >
                <XIcon />
              </Button>
            </li>
          ))}
        </ul>
      )}

      {history.length > 1 && (
        <details className="group mt-4 text-sm">
          <summary className="inline-flex cursor-pointer items-center gap-1.5 text-muted-foreground hover:text-foreground">
            <HistoryIcon className="size-3.5" />
            Fichiers précédents ({history.length - 1})
          </summary>
          <ul className="mt-2 divide-y rounded-lg border">
            {history.slice(1).map((h) => (
              <li key={h.path} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="min-w-0 truncate text-muted-foreground">
                  {formatDateTime(h.generated_at)}
                  {h.period_label ? ` · ${h.period_label}` : ""}
                  {h.dataset_name ? ` · ${h.dataset_name}` : ""}
                  {h.size ? ` · ${formatBytes(h.size)}` : ""}
                </span>
                <a href={downloadHref(report.id, h.path)} className="inline-flex shrink-0 items-center gap-1 text-primary hover:underline">
                  <DownloadIcon className="size-3.5" />
                  Télécharger
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  )
}
