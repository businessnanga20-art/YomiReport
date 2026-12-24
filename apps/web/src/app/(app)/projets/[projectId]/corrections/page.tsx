import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRightIcon, HistoryIcon, Loader2Icon, ShieldCheckIcon, ShieldQuestionIcon, TrendingUpIcon } from "lucide-react"

import { buttonVariants } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { EngineError } from "@/lib/engine"
import { formatNumber } from "@/lib/format"
import { hasFeature } from "@/lib/limits"
import type { OperationInfo, Severity, SuggestedStep } from "@/lib/quality"
import { getOperations, loadWorkspace } from "@/lib/quality-server"
import { cn } from "@/lib/utils"
import { RerunAuditButton } from "../audit/rerun-audit-button"
import { DatasetPicker } from "../dataset-picker"
import { ExportMenu } from "../export-menu"
import { ScoreRing, scoreTone } from "../score-ring"
import { WorkspaceEmpty } from "../workspace-empty"
import { WorkspaceJobs } from "../workspace-jobs"
import { CorrectionPlan, type PlanAnomaly } from "./correction-plan"
import { QuickClean } from "./quick-clean"
import { RecipesCard } from "./recipes-card"
import { TranslateCard } from "./translate-card"

export const metadata: Metadata = { title: "Corrections" }

/** Détails utiles aux choix humains (groupes, dates ambiguës, alternatives) — rien d'autre. */
function pickDetails(code: string, details: unknown): Record<string, unknown> {
  const d = (details ?? {}) as Record<string, unknown>
  if (code === "INC-01" || code === "DOU-03") return { groups: d.groups }
  if (code === "TYP-03")
    return { ambiguous_count: d.ambiguous_count, ambiguous_examples: d.ambiguous_examples, dayfirst: d.dayfirst, dayfirst_evidence: d.dayfirst_evidence }
  if (code.startsWith("PER")) return { alternatives: d.alternatives }
  return {}
}

export default async function CorrectionsPage({ params, searchParams }: PageProps<"/projets/[projectId]/corrections">) {
  const { projectId } = await params
  const sp = await searchParams
  const jeu = typeof sp.jeu === "string" ? sp.jeu : null
  const focus = typeof sp.anomalie === "string" && /^[0-9a-f-]{36}$/i.test(sp.anomalie) ? sp.anomalie : null
  const ws = await loadWorkspace(projectId, jeu)
  if (!ws.dataset || !ws.version) return <WorkspaceEmpty projectId={projectId} importing={ws.importing} what="Le plan de correction" />
  const { supabase, org, dataset, version, audit, activeJobs } = ws

  let operations: OperationInfo[] = []
  let operationsError: string | null = null
  const [opsResult, { data: anomalyRows }, { data: cols }, { data: firstVersion }, scriptAllowed, { data: recipeRows }] = await Promise.all([
    getOperations().catch((e: unknown) => e),
    audit?.status === "termine"
      ? supabase
          .from("anomalies")
          .select("id, code, family, title, severity, column_names, affected_rows, explanation, suggested_steps, safe, status, details")
          .eq("audit_id", audit.id)
          .eq("organization_id", org.id)
      : Promise.resolve({ data: [] }),
    supabase.from("columns").select("name, is_sensitive, detected_type, semantic_role, missing_count:profile->missing_count, distinct_count:profile->distinct_count").eq("dataset_version_id", version.id).eq("organization_id", org.id).order("position"),
    supabase
      .from("dataset_versions")
      .select("quality_score")
      .eq("dataset_id", dataset.id)
      .eq("organization_id", org.id)
      .eq("version_number", 1)
      .maybeSingle(),
    hasFeature(org.id, "script_export"),
    supabase
      .from("recipes")
      .select("id, name, steps, created_at")
      .eq("project_id", projectId)
      .eq("organization_id", org.id)
      .order("created_at", { ascending: false })
      .limit(50),
  ])
  if (Array.isArray(opsResult)) operations = opsResult
  else operationsError = opsResult instanceof EngineError ? opsResult.message : "Le catalogue des corrections est momentanément indisponible."

  const anomalies: PlanAnomaly[] = (anomalyRows ?? []).map((a) => ({
    id: a.id,
    code: a.code,
    family: a.family,
    title: a.title ?? a.code,
    severity: a.severity as Severity,
    column_names: a.column_names ?? [],
    affected_rows: a.affected_rows,
    explanation: a.explanation,
    suggested_steps: (Array.isArray(a.suggested_steps) ? a.suggested_steps : []) as SuggestedStep[],
    safe: a.safe,
    status: a.status as PlanAnomaly["status"],
    details: pickDetails(a.code, a.details),
  }))
  const running = activeJobs.length > 0
  const current = audit?.status === "termine" && audit.quality_score !== null ? Number(audit.quality_score) : null
  const initial = firstVersion?.quality_score === null || firstVersion?.quality_score === undefined ? null : Number(firstVersion.quality_score)
  const gain = current !== null && initial !== null && version.version_number > 1 ? current - initial : null

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <DatasetPicker datasets={ws.datasets.map((d) => ({ id: d.id, name: d.name }))} current={dataset.id} />
          <span className="text-sm text-muted-foreground">
            Version {version.version_number} · {formatNumber(version.row_count ?? 0)} lignes · {version.column_count} colonnes
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/projets/${projectId}/historique?jeu=${dataset.id}`} className={cn(buttonVariants({ variant: "ghost" }), "h-9")}>
            <HistoryIcon data-icon="inline-start" />
            Historique
          </Link>
          <ExportMenu datasetId={dataset.id} scriptAllowed={scriptAllowed} />
        </div>
      </div>

      <WorkspaceJobs initialJobIds={activeJobs.map((j) => j.id)}>
        <div className="space-y-6">
          <section className="flex flex-wrap items-center gap-6 rounded-xl border bg-card p-5 shadow-soft">
            <ScoreRing score={current} size={96} />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-sm text-muted-foreground">Score de qualité de la version {version.version_number}</p>
              {gain !== null && Math.abs(gain) >= 0.1 ? (
                <p className="flex items-center gap-2 text-lg font-semibold tracking-tight">
                  <TrendingUpIcon className={cn("size-5", scoreTone(current))} />
                  {initial !== null && Math.round(initial)} → {current !== null && Math.round(current)}
                  <span className={cn("text-sm font-medium", gain >= 0 ? "text-success" : "text-severity-blocking")}>
                    ({gain >= 0 ? "+" : ""}
                    {formatNumber(Math.round(gain * 10) / 10)} point{Math.abs(gain) >= 2 ? "s" : ""} depuis l&apos;import)
                  </span>
                </p>
              ) : (
                <p className="text-lg font-semibold tracking-tight">{gain === null ? "Point de départ : données telles qu'importées" : "Score inchangé depuis l'import"}</p>
              )}
              <p className="text-sm text-muted-foreground">
                Objectif : dépasser 95/100. Chaque correction appliquée relance l&apos;audit et met le score à jour.
              </p>
            </div>
            <Link href={`/projets/${projectId}/audit?jeu=${dataset.id}`} className={cn(buttonVariants({ variant: "outline" }), "h-9")}>
              <ShieldCheckIcon data-icon="inline-start" />
              Voir l&apos;audit
              <ArrowRightIcon data-icon="inline-end" />
            </Link>
          </section>

          {!ws.project.archived && !operationsError && (cols ?? []).length > 0 && (
            <QuickClean
              key={version.id}
              datasetId={dataset.id}
              versionId={version.id}
              rowCount={version.row_count ?? 0}
              exactDuplicates={anomalies.find((a) => a.code === "DOU-01" && a.status === "ouverte")?.affected_rows ?? null}
              columns={(cols ?? []).map((c) => ({
                name: c.name,
                type: c.detected_type,
                role: c.semantic_role,
                sensitive: c.is_sensitive,
                missing: Number(c.missing_count ?? 0),
                distinct: Number(c.distinct_count ?? 0),
                numeric: c.detected_type === "entier" || c.detected_type === "decimal",
              }))}
            />
          )}

          {audit?.status !== "termine" ? (
            running ? (
              <div className="space-y-3" aria-busy="true">
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2Icon className="size-4 animate-spin" />
                  Audit de la nouvelle version en cours : le plan de correction s&apos;affichera automatiquement.
                </p>
                <div className="h-24 animate-pulse rounded-xl bg-muted" />
                <div className="h-40 animate-pulse rounded-xl bg-muted" />
              </div>
            ) : (
              <EmptyState
                icon={ShieldQuestionIcon}
                title="Audit nécessaire"
                description="Le plan de correction se construit à partir de l'audit de la version courante. Lancez-le pour obtenir les étapes proposées."
                action={<RerunAuditButton datasetId={dataset.id} variant="default" label="Lancer l'audit" />}
              />
            )
          ) : (
            <CorrectionPlan
              anomalies={anomalies}
              operations={operations}
              operationsError={operationsError}
              columns={(cols ?? []).map((c) => c.name)}
              datasetId={dataset.id}
              versionId={version.id}
              projectId={projectId}
              focusId={focus}
            />
          )}

          {!ws.project.archived && (
            <TranslateCard projectId={projectId} datasetId={dataset.id} versionId={version.id} columns={(cols ?? []).filter((c) => !c.is_sensitive).map((c) => c.name)} />
          )}
          <RecipesCard
            projectId={projectId}
            datasetId={dataset.id}
            recipes={(recipeRows ?? []).map((r) => ({
              id: r.id,
              name: r.name,
              stepCount: Array.isArray(r.steps) ? r.steps.length : 0,
              createdAt: r.created_at,
            }))}
          />
        </div>
      </WorkspaceJobs>
    </div>
  )
}
