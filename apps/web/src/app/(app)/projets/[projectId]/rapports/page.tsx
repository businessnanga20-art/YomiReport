import type { Metadata } from "next"

import { getPlanState } from "@/lib/limits"
import { loadProjectReports } from "@/lib/reports"
import { ReportsBoard } from "./reports-board"

export const metadata: Metadata = { title: "Rapports" }

export default async function ProjectReportsPage({ params }: PageProps<"/projets/[projectId]/rapports">) {
  const { projectId } = await params
  const data = await loadProjectReports(projectId)
  const plan = await getPlanState(data.org.id)
  const editable = data.role !== "viewer" && !data.project.archived && !plan.readOnly

  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 py-8 sm:px-8">
      {plan.readOnly && data.role !== "viewer" && (
        <p role="status" className="rounded-lg border border-severity-major/25 bg-severity-major/5 px-3 py-2.5 text-sm">
          L&apos;abonnement de votre organisation n&apos;est plus actif : les rapports restent téléchargeables, mais ne peuvent plus être
          générés ni modifiés. Renouvelez-le depuis la page Abonnement.
        </p>
      )}
      {data.project.archived && data.role !== "viewer" && (
        <p role="status" className="rounded-lg border bg-muted/40 px-3 py-2.5 text-sm text-muted-foreground">
          Ce projet est archivé : restaurez-le pour créer ou générer des rapports.
        </p>
      )}
      <ReportsBoard
        projectId={projectId}
        reports={data.reports}
        datasets={data.datasets}
        indicators={data.indicators}
        dashboards={data.dashboards}
        editable={editable}
        activeJobs={data.activeJobs}
      />
    </div>
  )
}
