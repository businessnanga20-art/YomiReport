"use client"

import { useState, useTransition } from "react"
import { FileTextIcon, PlusIcon } from "lucide-react"
import { toast } from "sonner"

import { CommentaryDialog } from "@/components/reports/commentary-dialog"
import { RegenerateDialog } from "@/components/reports/regenerate-dialog"
import { ReportCard, type ReportCardHandlers } from "@/components/reports/report-card"
import { ReportFormDialog } from "@/components/reports/report-form-dialog"
import type { DatasetOption, NamedOption, ReportSummary } from "@/components/reports/types"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { EmptyState } from "@/components/ui/empty-state"
import {
  deleteReportAction,
  draftCommentaryAction,
  generateReportAction,
  removeItemAction,
  saveCommentaryAction,
  saveReportAction,
  setTemplateAction,
} from "./actions"

export function ReportsBoard({
  projectId,
  reports,
  datasets,
  indicators,
  dashboards,
  editable,
  activeJobs,
}: {
  projectId: string
  reports: ReportSummary[]
  datasets: DatasetOption[]
  indicators: NamedOption[]
  dashboards: NamedOption[]
  editable: boolean
  activeJobs: Record<string, string>
}) {
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<ReportSummary | null>(null)
  const [commentary, setCommentary] = useState<ReportSummary | null>(null)
  const [regenerate, setRegenerate] = useState<ReportSummary | null>(null)
  const [deleting, setDeleting] = useState<ReportSummary | null>(null)
  const [tracked, setTracked] = useState<Record<string, string>>({})
  const [pending, startTransition] = useTransition()
  const datasetName = (id: string | null | undefined) => datasets.find((d) => d.id === id)?.name ?? null

  const handlers: ReportCardHandlers = {
    generate: async (report) => {
      const res = await generateReportAction(report.id)
      if (!res.ok) return { error: res.error }
      if (res.message && res.message !== "Génération lancée.") toast.info(res.message)
      return { jobId: res.data?.jobId }
    },
    edit: (report) => {
      setEditing(report)
      setFormOpen(true)
    },
    commentary: (report) => setCommentary(report),
    regenerate: (report) => setRegenerate(report),
    toggleTemplate: (report) =>
      startTransition(async () => {
        const res = await setTemplateAction(report.id, !report.template)
        if (res.ok) toast.success(res.message)
        else toast.error(res.error)
      }),
    remove: (report) => setDeleting(report),
    removeItem: (report, itemId) =>
      startTransition(async () => {
        const res = await removeItemAction(report.id, itemId)
        if (res.ok) toast.success(res.message)
        else toast.error(res.error)
      }),
  }

  const newButton = editable ? (
    <Button
      className="h-9"
      onClick={() => {
        setEditing(null)
        setFormOpen(true)
      }}
    >
      <PlusIcon data-icon="inline-start" />
      Nouveau rapport
    </Button>
  ) : null

  const templates = reports.filter((r) => r.template)
  const others = reports.filter((r) => !r.template)

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Rapports</h2>
          <p className="text-sm text-muted-foreground">
            Rapports PDF, Excel et PowerPoint prêts à présenter, rapports d&apos;audit de qualité et modèles regénérables en un clic.
          </p>
        </div>
        {reports.length > 0 && newButton}
      </div>

      {reports.length === 0 ? (
        <EmptyState
          icon={FileTextIcon}
          title="Aucun rapport pour ce projet"
          description={
            editable
              ? "Créez un rapport PDF, Excel ou PowerPoint à partir de vos indicateurs et tableaux de bord, ou un rapport d'audit de la qualité des données."
              : "Les rapports créés par votre équipe apparaîtront ici et pourront être téléchargés."
          }
          action={newButton ?? undefined}
        />
      ) : (
        <>
          {templates.length > 0 && (
            <section aria-labelledby="rapports-modeles" className="space-y-3">
              <h3 id="rapports-modeles" className="text-sm font-medium text-muted-foreground">
                Modèles
              </h3>
              {templates.map((r) => (
                <ReportCard
                  key={r.id}
                  projectId={projectId}
                  report={r}
                  editable={editable}
                  datasetName={datasetName(r.config.dataset_id)}
                  initialJobId={activeJobs[r.id]}
                  trackJobId={tracked[r.id]}
                  handlers={editable ? handlers : undefined}
                />
              ))}
            </section>
          )}
          {others.length > 0 && (
            <section aria-labelledby="rapports-liste" className="space-y-3">
              {templates.length > 0 && (
                <h3 id="rapports-liste" className="text-sm font-medium text-muted-foreground">
                  Autres rapports
                </h3>
              )}
              {others.map((r) => (
                <ReportCard
                  key={r.id}
                  projectId={projectId}
                  report={r}
                  editable={editable}
                  datasetName={datasetName(r.config.dataset_id)}
                  initialJobId={activeJobs[r.id]}
                  trackJobId={tracked[r.id]}
                  handlers={editable ? handlers : undefined}
                />
              ))}
            </section>
          )}
        </>
      )}

      {editable && (
        <>
          <ReportFormDialog
            open={formOpen}
            onOpenChange={setFormOpen}
            report={editing}
            datasets={datasets}
            indicators={indicators}
            dashboards={dashboards}
            save={(reportId, values) => saveReportAction(projectId, reportId, values)}
          />
          {commentary && (
            <CommentaryDialog
              key={commentary.id}
              open={Boolean(commentary)}
              onOpenChange={(o) => !o && setCommentary(null)}
              report={commentary}
              draft={draftCommentaryAction}
              save={saveCommentaryAction}
            />
          )}
          {regenerate && (
            <RegenerateDialog
              key={regenerate.id}
              open={Boolean(regenerate)}
              onOpenChange={(o) => !o && setRegenerate(null)}
              report={regenerate}
              datasets={datasets}
              onGenerate={async (overrides) => {
                const res = await generateReportAction(regenerate.id, overrides)
                if (!res.ok) return res.error
                const jobId = res.data?.jobId
                if (jobId) setTracked((t) => ({ ...t, [regenerate.id]: jobId }))
                toast.success("Génération lancée : la progression s'affiche sur la carte du rapport.")
                return null
              }}
            />
          )}
          <Dialog open={Boolean(deleting)} onOpenChange={(o) => !o && setDeleting(null)}>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Supprimer ce rapport ?</DialogTitle>
                <DialogDescription>
                  « {deleting?.name} » et tous ses fichiers générés seront supprimés. Les données, indicateurs et tableaux de bord ne sont
                  pas touchés. Cette action est irréversible.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" className="h-9" onClick={() => setDeleting(null)}>
                  Annuler
                </Button>
                <Button
                  variant="destructive"
                  className="h-9"
                  disabled={pending}
                  onClick={() =>
                    startTransition(async () => {
                      if (!deleting) return
                      const res = await deleteReportAction(deleting.id)
                      if (res.ok) {
                        toast.success(res.message)
                        setDeleting(null)
                      } else toast.error(res.error)
                    })
                  }
                >
                  Supprimer le rapport
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  )
}
