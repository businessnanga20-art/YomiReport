import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { GaugeIcon, UploadIcon } from "lucide-react"

import type { CompareDataset, CompareItem, CompareVersion } from "@/components/indicators/comparison-panel"
import { ComparisonPanel } from "@/components/indicators/comparison-panel"
import type { IndicatorComputed } from "@/components/indicators/indicator-card"
import type { DatasetOption } from "@/components/indicators/indicator-editor"
import { IndicatorList, type IndicatorListItem, NewIndicatorButton } from "@/components/indicators/indicator-list"
import { chartForPlan, isDateColumn, isScalarPlan } from "@/components/indicators/plan-builder"
import { ProposeDialog } from "@/components/indicators/propose-dialog"
import { buttonVariants } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Skeleton } from "@/components/ui/skeleton"
import { formatDate } from "@/lib/format"
import {
  type DatasetSourceInfo,
  INDICATOR_COLUMNS,
  type IndicatorRecord,
  computeIndicatorValues,
  datasetVersions,
  projectDatasets,
  toIndicatorRecord,
} from "@/lib/indicators"
import { getProject } from "@/lib/projects"
import { canEdit } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Indicateurs" }

function toListItem(ind: IndicatorRecord, datasetName: string | null): IndicatorListItem {
  return {
    view: {
      id: ind.id,
      name: ind.name,
      format: ind.format,
      unit: ind.unit,
      target: ind.target,
      direction: ind.thresholds.direction ?? "higher_is_better",
      datasetName,
      description: ind.definition.description,
      chart: chartForPlan(ind.definition.plan),
      isAuto: ind.is_auto,
    },
    editable: {
      id: ind.id,
      name: ind.name,
      dataset_id: ind.definition.dataset_id,
      spec: ind.definition.spec ?? null,
      format: ind.format,
      unit: ind.unit,
      target: ind.target,
      direction: ind.thresholds.direction ?? "higher_is_better",
      green: ind.thresholds.green ?? null,
      orange: ind.thresholds.orange ?? null,
      description: ind.definition.description ?? null,
      isLibrary: Boolean(ind.definition.library_id),
    },
  }
}

export default async function IndicatorsPage({ params }: PageProps<"/projets/[projectId]/indicateurs">) {
  const { projectId } = await params
  const { org, role, project } = await getProject(projectId)
  const supabase = await createClient()
  const [sources, { data: rows }] = await Promise.all([
    projectDatasets(org.id, projectId),
    supabase.from("indicators").select(INDICATOR_COLUMNS).eq("project_id", projectId).eq("organization_id", org.id).order("created_at", { ascending: true }),
  ])
  const indicators = (rows ?? []).map(toIndicatorRecord)
  const editable = canEdit(role) && !project.archived
  const datasets: DatasetOption[] = sources.map((s) => ({ id: s.datasetId, name: s.datasetName, columns: s.columns }))
  const nameOf = new Map(sources.map((s) => [s.datasetId, s.datasetName]))
  const items = indicators.map((i) => toListItem(i, nameOf.get(i.definition.dataset_id) ?? null))

  if (!sources.length && !indicators.length) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-8">
        <EmptyState
          icon={UploadIcon}
          title="Aucun jeu de données"
          description={
            editable
              ? "Importez un fichier Excel ou CSV dans ce projet : YomiReport vous proposera ensuite les indicateurs pertinents."
              : "Ce projet ne contient pas encore de données. Les indicateurs apparaîtront ici dès qu'un analyste les aura définis."
          }
          action={
            editable && (
              <Link href={`/projets/${projectId}`} className={buttonVariants({ variant: "default" })}>
                <UploadIcon data-icon="inline-start" />
                Importer un fichier
              </Link>
            )
          }
        />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Indicateurs</h2>
          <p className="text-sm text-muted-foreground">
            Valeur actuelle, variation par rapport à la période précédente et niveau d&apos;alerte de chaque indicateur suivi.
          </p>
        </div>
        {editable && (
          <div className="flex flex-wrap gap-2">
            <ProposeDialog projectId={projectId} datasets={datasets.map((d) => ({ id: d.id, name: d.name }))} />
            <NewIndicatorButton projectId={projectId} datasets={datasets} defaultCurrency={org.defaultCurrency} />
          </div>
        )}
      </div>

      {indicators.length === 0 ? (
        <EmptyState
          icon={GaugeIcon}
          title="Aucun indicateur pour l'instant"
          description={
            editable
              ? "Laissez YomiReport proposer les indicateurs adaptés à vos colonnes, ou créez le vôtre sans écrire de code."
              : "Aucun indicateur n'a encore été défini dans ce projet."
          }
          action={editable && <ProposeDialog projectId={projectId} datasets={datasets.map((d) => ({ id: d.id, name: d.name }))} />}
        />
      ) : (
        <Suspense fallback={<IndicatorGridSkeleton count={indicators.length} />}>
          <IndicatorValues
            projectId={projectId}
            indicators={indicators}
            items={items}
            sources={sources}
            datasets={datasets}
            editable={editable}
            defaultCurrency={org.defaultCurrency}
          />
        </Suspense>
      )}

      {indicators.length > 0 && (
        <Suspense fallback={<Skeleton className="h-48 rounded-xl" />}>
          <Comparison organizationId={org.id} projectId={projectId} indicators={indicators} sources={sources} />
        </Suspense>
      )}
    </div>
  )
}

async function IndicatorValues({
  projectId,
  indicators,
  items,
  sources,
  datasets,
  editable,
  defaultCurrency,
}: {
  projectId: string
  indicators: IndicatorRecord[]
  items: IndicatorListItem[]
  sources: DatasetSourceInfo[]
  datasets: DatasetOption[]
  editable: boolean
  defaultCurrency: string
}) {
  const values = await computeIndicatorValues(indicators, new Map(sources.map((s) => [s.datasetId, s])))
  const computed: Record<string, IndicatorComputed> = {}
  for (const [id, v] of Object.entries(values)) {
    computed[id] = {
      ok: v.ok,
      error: v.error,
      kind: v.kind,
      value: v.value ?? null,
      previous: v.previous ?? null,
      pct: v.pct ?? null,
      periods: v.periods ?? null,
      status: v.status ?? null,
      progress: v.progress ?? null,
      result: v.kind === "table" ? v.result : undefined,
    }
  }
  return <IndicatorList projectId={projectId} items={items} values={computed} datasets={datasets} editable={editable} defaultCurrency={defaultCurrency} />
}

async function Comparison({
  organizationId,
  projectId,
  indicators,
  sources,
}: {
  organizationId: string
  projectId: string
  indicators: IndicatorRecord[]
  sources: DatasetSourceInfo[]
}) {
  const versions = await datasetVersions(
    organizationId,
    sources.map((s) => s.datasetId)
  )
  const nameOf = new Map(sources.map((s) => [s.datasetId, s.datasetName]))
  const datasets: CompareDataset[] = sources.map((s) => ({
    id: s.datasetId,
    name: s.datasetName,
    dateColumns: s.columns.filter(isDateColumn).map((c) => c.name),
    currentVersionId: s.versionId,
  }))
  const items: CompareItem[] = indicators.map((i) => ({
    kind: "indicator",
    id: i.id,
    name: i.name,
    dataset_id: i.definition.dataset_id,
    scalar: isScalarPlan(i.definition.plan),
  }))
  const compareVersions: CompareVersion[] = versions.map((v) => ({
    id: v.id,
    dataset_id: v.dataset_id,
    label: `${nameOf.get(v.dataset_id) ?? "Fichier"} — version ${v.version_number} (${formatDate(v.created_at)})${v.note ? ` · ${v.note}` : ""}`,
  }))
  return <ComparisonPanel projectId={projectId} datasets={datasets} items={items} versions={compareVersions} />
}

function IndicatorGridSkeleton({ count }: { count: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-busy="true" aria-label="Calcul des indicateurs en cours">
      {Array.from({ length: Math.min(8, Math.max(4, count)) }, (_, i) => (
        <div key={i} className="space-y-3 rounded-xl border bg-card p-5">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-3 w-1/3" />
          <Skeleton className="h-9 w-1/2" />
          <Skeleton className="h-3 w-1/3" />
        </div>
      ))}
    </div>
  )
}
