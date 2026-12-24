import type { Metadata } from "next"
import { DownloadIcon, HistoryIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { NativeSelect } from "@/components/ui/native-select"
import { PERIODS, activityLabel, historyFilters } from "@/lib/activity"
import { formatDateTime, formatNumber } from "@/lib/format"
import { projectPeople } from "@/lib/project-people"
import { getOperations, loadWorkspace } from "@/lib/quality-server"
import { cn } from "@/lib/utils"
import { DatasetPicker } from "../dataset-picker"
import { VersionAction } from "./version-actions"

export const metadata: Metadata = { title: "Historique" }

export default async function HistoryPage({ params, searchParams }: PageProps<"/projets/[projectId]/historique">) {
  const { projectId } = await params
  const sp = await searchParams
  const param = (k: string) => (typeof sp[k] === "string" ? sp[k] : null)
  const { supabase, org, project, datasets, dataset } = await loadWorkspace(projectId, param("jeu"))
  const { since, period, person } = historyFilters(param)

  const [{ data: versions }, { data: steps }, { data: events, error }, people, operations] = await Promise.all([
    dataset
      ? supabase
          .from("dataset_versions")
          .select("id, version_number, note, row_count, column_count, quality_score, created_at, created_by")
          .eq("dataset_id", dataset.id)
          .eq("organization_id", org.id)
          .order("version_number", { ascending: false })
      : Promise.resolve({ data: [] }),
    dataset
      ? supabase.from("transform_steps").select("id, operation, to_version_id, rows_affected, undone").eq("dataset_id", dataset.id).eq("organization_id", org.id).order("applied_at")
      : Promise.resolve({ data: [] }),
    supabase.rpc("project_history", { project: projectId, since, person: person ?? undefined, max_rows: 200 }),
    projectPeople(org.id, projectId),
    // Libellés seulement : l'historique reste lisible si le moteur est en veille.
    getOperations().catch(() => []),
  ])
  const names = new Map(people.map((p) => [p.id, p.name]))
  const operation = new Map(operations.map((o) => [o.op, o.label]))
  const current = dataset?.current_version_id
  const undoable = (steps ?? []).some((s) => s.to_version_id === current && !s.undone)
  const query = new URLSearchParams({ periode: period, ...(person ? { personne: person } : {}) })

  return (
    <div className="mx-auto max-w-7xl space-y-10 px-4 py-8 sm:px-8">
      {dataset && (
        <section className="space-y-4" aria-labelledby="versions-t">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="versions-t" className="text-lg font-semibold tracking-tight">
              Versions des données
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <DatasetPicker datasets={datasets.map((d) => ({ id: d.id, name: d.name }))} current={dataset.id} />
              {undoable && !project.archived && <VersionAction datasetId={dataset.id} />}
            </div>
          </div>
          <ol className="divide-y rounded-xl border bg-card">
            {(versions ?? []).map((v) => {
              const applied = (steps ?? []).filter((s) => s.to_version_id === v.id)
              return (
                <li key={v.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      Version {v.version_number}
                      {v.id === current && <Badge variant="success">Version actuelle</Badge>}
                      {v.quality_score !== null && <Badge variant="outline">Qualité {Math.round(Number(v.quality_score))}/100</Badge>}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {formatDateTime(v.created_at)} · {(v.created_by && names.get(v.created_by)) || "Automatique"} · {formatNumber(v.row_count ?? 0)} lignes · {v.column_count} colonnes
                      {v.note ? ` · ${v.note}` : ""}
                    </p>
                    {applied.length > 0 && (
                      <ul className="list-inside list-disc text-sm text-muted-foreground">
                        {applied.map((s) => (
                          <li key={s.id} className={cn(s.undone && "line-through")}>
                            {operation.get(s.operation) ?? "Correction"}
                            {s.rows_affected !== null && ` (${formatNumber(s.rows_affected)} ligne${s.rows_affected > 1 ? "s" : ""})`}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {v.id !== current && !project.archived && <VersionAction datasetId={dataset.id} version={{ id: v.id, number: v.version_number }} />}
                </li>
              )
            })}
          </ol>
        </section>
      )}

      <section className="space-y-4" aria-labelledby="activite-t">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="activite-t" className="text-lg font-semibold tracking-tight">
            Activité du projet
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <form className="flex flex-wrap items-center gap-2">
              {dataset && <input type="hidden" name="jeu" value={dataset.id} />}
              <NativeSelect name="periode" aria-label="Période" className="w-44 [&_select]:h-9" defaultValue={period}>
                {PERIODS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </NativeSelect>
              <NativeSelect name="personne" aria-label="Personne" className="w-44 [&_select]:h-9" defaultValue={person ?? ""}>
                <option value="">Tout le monde</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect>
              <Button type="submit" variant="outline" className="h-9">
                Filtrer
              </Button>
            </form>
            <a href={`/api/projets/${projectId}/historique?${query}`} download className={cn(buttonVariants({ variant: "outline" }), "h-9")}>
              <DownloadIcon data-icon="inline-start" />
              Exporter en CSV
            </a>
          </div>
        </div>
        {error ? (
          <p className="text-sm text-destructive">L&apos;activité n&apos;a pas pu être lue. Rechargez la page.</p>
        ) : !events.length ? (
          <EmptyState icon={HistoryIcon} title="Aucune activité" description="Rien ne correspond à ces filtres." />
        ) : (
          <ol className="divide-y rounded-xl border bg-card">
            {events.map((e, i) => (
              <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm">
                <span className="min-w-0">
                  <span className="font-medium">{activityLabel(e.action)}</span>
                  {e.label && <span className="text-muted-foreground"> · {e.label}</span>}
                </span>
                <span className="text-muted-foreground">
                  {e.full_name ?? "Automatique"} · {formatDateTime(e.created_at)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  )
}
