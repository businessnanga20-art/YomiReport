"use client"

import { useState } from "react"
import { FileTextIcon, GitCompareArrowsIcon, LayoutDashboardIcon, LineChartIcon, type LucideIcon, PieChartIcon, SparklesIcon, TrendingUpIcon, ZapIcon } from "lucide-react"

import { addInsightAction } from "@/app/(app)/projets/[projectId]/decouvertes/actions"
import { AnalysisChart } from "@/components/analysis/analysis-chart"
import type { AnalysisResult } from "@/components/analysis/types"
import { AddToDialog } from "@/components/assistant/add-to-dialog"
import type { TargetOption } from "@/components/assistant/types"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

export type Insight = {
  id: string
  kind: "tendance" | "inhabituel" | "prevision" | "concentration" | "ecart" | "lien"
  title: string
  text: string
  caution: string | null
  plan: Record<string, unknown>
  result: AnalysisResult
}

const KINDS: Record<Insight["kind"], { label: string; icon: LucideIcon }> = {
  tendance: { label: "Tendance", icon: TrendingUpIcon },
  inhabituel: { label: "Inhabituel", icon: ZapIcon },
  prevision: { label: "Prévision", icon: LineChartIcon },
  concentration: { label: "Concentration", icon: PieChartIcon },
  ecart: { label: "Écart", icon: GitCompareArrowsIcon },
  lien: { label: "Lien", icon: SparklesIcon },
}

export function InsightCard({
  insight,
  projectId,
  datasetId,
  editable,
  dashboards,
  reports,
}: {
  insight: Insight
  projectId: string
  datasetId: string
  editable: boolean
  dashboards: TargetOption[]
  reports: TargetOption[]
}) {
  const [dialog, setDialog] = useState<"dashboard" | "report" | null>(null)
  const { label, icon: Icon } = KINDS[insight.kind] ?? KINDS.lien
  // Le graphique d'une prévision n'est pas un calcul rejouable : il reste sur cette page.
  const reusable = editable && insight.kind !== "prevision"
  return (
    <article className="flex min-w-0 flex-col rounded-xl border bg-card p-5 shadow-soft" aria-label={insight.title}>
      <Badge variant={insight.kind === "inhabituel" ? "major" : "data"}>
        <Icon />
        {label}
      </Badge>
      <h3 className="mt-3 font-semibold tracking-tight">{insight.title}</h3>
      <p className="mt-1.5 text-sm text-muted-foreground">{insight.text}</p>
      <div className="mt-4">
        <AnalysisChart result={insight.result} height={240} ariaLabel={insight.title} />
      </div>
      <div className="mt-auto space-y-3 pt-4">
        {insight.caution && <p className="border-l-2 pl-3 text-xs text-muted-foreground">{insight.caution}</p>}
        {reusable && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setDialog("dashboard")}>
              <LayoutDashboardIcon data-icon="inline-start" />
              Ajouter au tableau de bord
            </Button>
            <Button variant="outline" size="sm" onClick={() => setDialog("report")}>
              <FileTextIcon data-icon="inline-start" />
              Ajouter au rapport
            </Button>
          </div>
        )}
      </div>
      {dialog && (
        <AddToDialog
          open
          onOpenChange={(open) => !open && setDialog(null)}
          kind={dialog}
          targets={dialog === "dashboard" ? dashboards : reports}
          defaultTitle={insight.title.slice(0, 200)}
          href={`/projets/${projectId}/${dialog === "dashboard" ? "tableaux-de-bord" : "rapports"}`}
          submit={(target) =>
            addInsightAction(projectId, {
              kind: dialog,
              datasetId,
              plan: insight.plan,
              note: [insight.text, insight.caution].filter(Boolean).join(" "),
              target,
            })
          }
          onAdded={() => {}}
        />
      )}
    </article>
  )
}
