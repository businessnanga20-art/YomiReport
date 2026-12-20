"use client"

import { useState } from "react"
import { AlertTriangleIcon, DownloadIcon, FileTextIcon, LayoutDashboardIcon, ListChecksIcon } from "lucide-react"

import { AnalysisChart, ResultTable } from "@/components/analysis/analysis-chart"
import type { AnalysisResult } from "@/components/analysis/types"
import { AddToDialog } from "@/components/assistant/add-to-dialog"
import { CodePanel } from "@/components/assistant/code-panel"
import { downloadCsv } from "@/components/assistant/export-csv"
import type { MissionView, TargetOption } from "@/components/assistant/types"
import { Button } from "@/components/ui/button"
import { formatNumber } from "@/lib/format"
import { addMissionToDashboardAction, addMissionToReportAction } from "@/app/(app)/projets/[projectId]/assistant/actions"

type Props = {
  mission: MissionView & { result: AnalysisResult }
  dashboards: TargetOption[]
  reports: TargetOption[]
  onDashboardCreated: (t: TargetOption) => void
  onReportCreated: (t: TargetOption) => void
  readOnly: boolean
}

function methodLines(result: AnalysisResult): string[] {
  const m = result.method
  if (!m) return []
  return Array.isArray(m) ? m : [m]
}

/** Réponse d'analyse : chiffre clé, graphique, tableau, méthode, code et actions. */
export function AnalysisAnswer({ mission, dashboards, reports, onDashboardCreated, onReportCreated, readOnly }: Props) {
  const { result } = mission
  const [dialog, setDialog] = useState<"dashboard" | "report" | null>(null)
  const [showCode, setShowCode] = useState(false)
  const title = mission.title ?? result.title ?? mission.question.slice(0, 120)
  const chart = result.chart ?? "table"
  const showChart = chart !== "table" && chart !== "pivot" && result.rows.length > 0
  const method = methodLines(result)

  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <p className="text-xs font-semibold tracking-wide text-brand-accent uppercase">{title}</p>
        {mission.answer && <p className="text-base leading-relaxed font-medium text-foreground">{mission.answer}</p>}
        {mission.explanation && <p className="text-sm leading-relaxed text-muted-foreground">{mission.explanation}</p>}
      </div>

      {showChart && (
        <div className="rounded-lg border bg-background p-3">
          <AnalysisChart result={result} height={chart === "kpi" ? undefined : 300} ariaLabel={title} />
        </div>
      )}

      {chart !== "kpi" && (
        <div className="space-y-1.5">
          <ResultTable result={result} maxRows={50} className="max-h-96" />
          <p className="text-xs text-muted-foreground">
            {formatNumber(result.row_count)} ligne
            {result.row_count > 1 ? "s" : ""} de résultat
            {result.rows_considered !== undefined &&
              ` · calculé sur ${formatNumber(result.rows_considered)} ligne${result.rows_considered > 1 ? "s" : ""} de données`}
            {result.truncated && " · résultat tronqué (exportez-le pour tout voir)"}
          </p>
        </div>
      )}

      <div className="rounded-lg border bg-surface-2/60 p-3">
        <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          <ListChecksIcon className="size-3.5" aria-hidden />
          Méthode
        </p>
        <ul className="space-y-0.5 text-sm text-muted-foreground">
          {method.length ? method.map((line, i) => <li key={i}>{line}</li>) : <li>Calcul sur l&apos;ensemble du jeu de données.</li>}
          {mission.datasetName && <li>Source : {mission.datasetName}.</li>}
        </ul>
        {!!result.warnings?.length && (
          <ul className="mt-2 space-y-0.5 text-sm text-severity-major">
            {result.warnings.map((w, i) => (
              <li key={i} className="flex gap-1.5">
                <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                {w}
              </li>
            ))}
          </ul>
        )}
      </div>

      {result.code && (
        <div className="space-y-2">
          <Button variant="ghost" size="sm" onClick={() => setShowCode((v) => !v)} aria-expanded={showCode}>
            {showCode ? "Masquer le code de l'analyse" : "Voir le code de l'analyse (Python et SQL)"}
          </Button>
          {showCode && <CodePanel code={result.code} />}
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-t pt-4">
        <Button variant="outline" size="sm" onClick={() => setDialog("dashboard")} disabled={readOnly}>
          <LayoutDashboardIcon data-icon="inline-start" />
          Ajouter au tableau de bord
        </Button>
        <Button variant="outline" size="sm" onClick={() => setDialog("report")} disabled={readOnly}>
          <FileTextIcon data-icon="inline-start" />
          Ajouter au rapport
        </Button>
        <Button variant="outline" size="sm" onClick={() => downloadCsv(result, title)}>
          <DownloadIcon data-icon="inline-start" />
          Exporter (CSV)
        </Button>
      </div>

      <AddToDialog
        open={dialog === "dashboard"}
        onOpenChange={(o) => setDialog(o ? "dashboard" : null)}
        kind="dashboard"
        targets={dashboards}
        defaultTitle={title}
        href={`/projets/${mission.projectId}/tableaux-de-bord`}
        submit={async (input) => {
          const res = await addMissionToDashboardAction(mission.projectId, mission.id, input)
          return res.ok
            ? {
                ...res,
                data: res.data && {
                  id: res.data.dashboardId,
                  name: res.data.dashboardName,
                },
              }
            : res
        }}
        onAdded={onDashboardCreated}
      />
      <AddToDialog
        open={dialog === "report"}
        onOpenChange={(o) => setDialog(o ? "report" : null)}
        kind="report"
        targets={reports}
        defaultTitle={title}
        href={`/projets/${mission.projectId}/rapports`}
        submit={async (input) => {
          const res = await addMissionToReportAction(mission.projectId, mission.id, input)
          return res.ok
            ? {
                ...res,
                data: res.data && {
                  id: res.data.reportId,
                  name: res.data.reportName,
                },
              }
            : res
        }}
        onAdded={onReportCreated}
      />
    </div>
  )
}
