import type { Metadata } from "next"
import Link from "next/link"
import { AlertTriangleIcon, ArrowRightIcon, Loader2Icon, ShieldQuestionIcon, TableIcon } from "lucide-react"

import { buttonVariants } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { formatDateTime, formatNumber } from "@/lib/format"
import { DIMENSIONS, SEVERITIES, SEVERITY_HINTS, SEVERITY_LABELS, type Severity, type SuggestedStep } from "@/lib/quality"
import { loadWorkspace } from "@/lib/quality-server"
import { cn } from "@/lib/utils"
import { DatasetPicker } from "../dataset-picker"
import { ScoreRing, scoreBar, scoreTone } from "../score-ring"
import { WorkspaceEmpty } from "../workspace-empty"
import { WorkspaceJobs } from "../workspace-jobs"
import { type AnomalyItem, AnomalyBrowser } from "./anomaly-browser"
import { ColumnRolesDialog, type RoleColumn } from "./column-roles-dialog"
import { type CustomRule, CustomRules } from "./custom-rules"
import { RerunAuditButton } from "./rerun-audit-button"

export const metadata: Metadata = { title: "Audit" }

type Summary = {
  anomaly_count?: number
  by_severity?: Partial<Record<Severity, number>>
  column_scores?: Record<string, number>
  sampled?: boolean
  sampling_note?: string | null
  duration_ms?: number
}

export default async function AuditPage({ params, searchParams }: PageProps<"/projets/[projectId]/audit">) {
  const { projectId } = await params
  const sp = await searchParams
  const jeu = typeof sp.jeu === "string" ? sp.jeu : null
  const ws = await loadWorkspace(projectId, jeu)
  if (!ws.dataset || !ws.version) return <WorkspaceEmpty projectId={projectId} importing={ws.importing} what="L'audit de qualité" />

  const { supabase, org, dataset, version, audit, activeJobs } = ws
  const [{ data: anomalyRows }, { data: cols }, { data: ruleRows }] = await Promise.all([
    audit
      ? supabase
          .from("anomalies")
          .select("id, code, family, title, severity, column_names, affected_rows, affected_pct, row_indices, examples, explanation, suggested_steps, safe, status")
          .eq("audit_id", audit.id)
          .eq("organization_id", org.id)
      : Promise.resolve({ data: [] }),
    supabase
      .from("columns")
      .select("id, name, position, detected_type, semantic_role, role_confirmed, is_sensitive, profile->missing_rate")
      .eq("dataset_version_id", version.id)
      .eq("organization_id", org.id)
      .order("position"),
    supabase
      .from("custom_rules")
      .select("id, name, active, definition")
      .eq("project_id", projectId)
      .eq("organization_id", org.id)
      .order("created_at"),
  ])

  const anomalies: AnomalyItem[] = (anomalyRows ?? []).map((a) => ({
    id: a.id,
    code: a.code,
    family: a.family,
    title: a.title ?? a.code,
    severity: a.severity as Severity,
    column_names: a.column_names ?? [],
    affected_rows: a.affected_rows,
    affected_pct: a.affected_pct === null ? null : Number(a.affected_pct),
    row_count: (a.row_indices ?? []).length,
    examples: (Array.isArray(a.examples) ? a.examples : []) as AnomalyItem["examples"],
    explanation: a.explanation,
    suggested_steps: (Array.isArray(a.suggested_steps) ? a.suggested_steps : []) as SuggestedStep[],
    safe: a.safe,
    status: a.status as AnomalyItem["status"],
  }))
  const roleColumns: RoleColumn[] = (cols ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    detected_type: c.detected_type,
    semantic_role: c.semantic_role,
    role_confirmed: c.role_confirmed,
    is_sensitive: c.is_sensitive,
    missing_rate: typeof c.missing_rate === "number" ? c.missing_rate : null,
  }))
  const rules = (ruleRows ?? []) as unknown as CustomRule[]

  const auditRunning = activeJobs.some((j) => j.type === "audit" || j.type === "transform")
  const finished = audit?.status === "termine"
  const summary = (audit?.summary ?? {}) as Summary
  const dims = (audit?.dimension_scores ?? {}) as Record<string, number>
  const openBySeverity = Object.fromEntries(
    SEVERITIES.map((s) => [s, anomalies.filter((a) => a.severity === s && a.status === "ouverte").length])
  ) as Record<Severity, number>
  const columnScores = Object.entries(summary.column_scores ?? {})

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <DatasetPicker datasets={ws.datasets.map((d) => ({ id: d.id, name: d.name }))} current={dataset.id} />
          <span className="text-sm text-muted-foreground">
            Version {version.version_number} · {formatNumber(version.row_count ?? 0)} lignes · {version.column_count} colonnes
          </span>
        </div>
      </div>

      <WorkspaceJobs initialJobIds={activeJobs.map((j) => j.id)}>
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Link href={`/projets/${projectId}/donnees/${dataset.id}`} className={cn(buttonVariants({ variant: "ghost" }), "h-9")}>
              <TableIcon data-icon="inline-start" />
              Données
            </Link>
            <ColumnRolesDialog datasetId={dataset.id} columns={roleColumns} domain={dataset.domain} />
            <RerunAuditButton datasetId={dataset.id} />
            {finished && (
              <Link href={`/projets/${projectId}/corrections?jeu=${dataset.id}`} className={cn(buttonVariants({ variant: "default" }), "h-9")}>
                Plan de correction
                <ArrowRightIcon data-icon="inline-end" />
              </Link>
            )}
          </div>

          {!finished ? (
            auditRunning ? (
              <AuditSkeleton />
            ) : audit?.status === "echoue" || audit?.status === "en_cours" ? (
              <EmptyState
                icon={AlertTriangleIcon}
                title="L'audit n'a pas pu aboutir"
                description="Le contrôle de cette version s'est interrompu. Relancez-le : vos données n'ont pas été modifiées."
                action={<RerunAuditButton datasetId={dataset.id} variant="default" />}
              />
            ) : (
              <EmptyState
                icon={ShieldQuestionIcon}
                title="Aucun audit pour cette version"
                description="Lancez l'audit pour contrôler la qualité des données : structure, types, manquants, doublons, incohérences, valeurs aberrantes, données personnelles…"
                action={<RerunAuditButton datasetId={dataset.id} variant="default" label="Lancer l'audit" />}
              />
            )
          ) : (
            <>
              <section aria-label="Score de qualité" className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                <div className="flex flex-col gap-6 rounded-xl border bg-card p-6 shadow-soft sm:flex-row sm:items-center">
                  <div className="flex flex-col items-center gap-2">
                    <ScoreRing score={audit.quality_score === null ? null : Number(audit.quality_score)} />
                    <span className="text-xs text-muted-foreground">Score de qualité</span>
                  </div>
                  <ul className="grid flex-1 gap-3 sm:grid-cols-2">
                    {DIMENSIONS.map((d) => {
                      const v = typeof dims[d.key] === "number" ? dims[d.key] : null
                      return (
                        <li key={d.key} title={d.hint}>
                          <div className="flex items-baseline justify-between gap-2 text-sm">
                            <span className="truncate">{d.label}</span>
                            <span className={cn("font-semibold tabular-nums", scoreTone(v))}>{v === null ? "—" : Math.round(v)}</span>
                          </div>
                          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                            <div className={cn("h-full rounded-full", scoreBar(v))} style={{ width: `${v ?? 0}%` }} />
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  {SEVERITIES.map((s) => (
                    <div key={s} className="flex flex-col justify-between rounded-xl border bg-card p-4 shadow-soft">
                      <span
                        className={cn(
                          "text-xs font-medium",
                          s === "bloquante" ? "text-severity-blocking" : s === "importante" ? "text-severity-major" : "text-severity-minor"
                        )}
                      >
                        {SEVERITY_LABELS[s]}s
                      </span>
                      <span className="mt-2 text-3xl font-semibold tracking-tight tabular-nums">{openBySeverity[s]}</span>
                      <span className="text-xs text-muted-foreground">{SEVERITY_HINTS[s]}</span>
                    </div>
                  ))}
                  <p className="col-span-3 text-xs text-muted-foreground">
                    Audit du {formatDateTime(audit.finished_at ?? audit.created_at)}
                    {summary.duration_ms ? ` · ${formatNumber(Math.max(1, Math.round(summary.duration_ms / 1000)))} s` : ""}
                    {summary.sampled && summary.sampling_note ? ` · ${summary.sampling_note}` : ""}
                  </p>
                </div>
              </section>

              {columnScores.length > 0 && (
                <section aria-labelledby="col-quality" className="rounded-xl border bg-card p-5 shadow-soft">
                  <h3 id="col-quality" className="text-sm font-semibold tracking-tight">
                    Qualité par colonne
                  </h3>
                  <ul className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-5">
                    {columnScores.map(([name, score]) => (
                      <li
                        key={name}
                        className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs"
                        title={`${name} : ${Math.round(score)}/100`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span className={cn("size-2 shrink-0 rounded-full", scoreBar(score))} aria-hidden />
                          <span className="truncate">{name}</span>
                        </span>
                        <span className={cn("font-semibold tabular-nums", scoreTone(score))}>{Math.round(score)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <AnomalyBrowser anomalies={anomalies} projectId={projectId} datasetId={dataset.id} />
            </>
          )}

          <CustomRules projectId={projectId} rules={rules} columns={roleColumns.map((c) => c.name)} />
        </div>
      </WorkspaceJobs>
    </div>
  )
}

function AuditSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2Icon className="size-4 animate-spin" />
        L&apos;audit est en cours : les résultats s&apos;afficheront automatiquement.
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="h-48 animate-pulse rounded-xl bg-muted" />
        <div className="h-48 animate-pulse rounded-xl bg-muted" />
      </div>
      <div className="h-72 animate-pulse rounded-xl bg-muted" />
    </div>
  )
}
