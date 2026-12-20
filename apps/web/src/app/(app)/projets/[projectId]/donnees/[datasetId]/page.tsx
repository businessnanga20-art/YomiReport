import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { ChevronLeftIcon, ShieldCheckIcon } from "lucide-react"

import { buttonVariants } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { getDataset } from "@/lib/datasets"
import { formatDateTime, formatNumber } from "@/lib/format"
import { cn } from "@/lib/utils"
import { QualityPill } from "../../quality-pill"
import { GridSection } from "./grid-section"
import { VersionSelect } from "./version-select"

export const metadata: Metadata = { title: "Données" }

export default async function DatasetPage({ params, searchParams }: PageProps<"/projets/[projectId]/donnees/[datasetId]">) {
  const { projectId, datasetId } = await params
  const sp = await searchParams
  const versionParam = typeof sp.version === "string" ? sp.version : null
  const anomalyId = typeof sp.anomalie === "string" ? sp.anomalie : null
  const { role, supabase, dataset, version, org } = await getDataset(datasetId, versionParam)
  if (role === "viewer") redirect(`/projets/${projectId}/tableaux-de-bord`)
  if (dataset.project_id !== projectId) redirect(`/projets/${dataset.project_id}/donnees/${datasetId}`)

  if (!version?.storage_path) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-8">
        <EmptyState icon={ShieldCheckIcon} title="Import en cours" description="Les données seront visibles dès la fin de l'import." />
      </div>
    )
  }

  const [{ data: versions }, { data: cols }, anomalyResult] = await Promise.all([
    supabase
      .from("dataset_versions")
      .select("id, version_number, note, created_at, row_count")
      .eq("dataset_id", datasetId)
      .order("version_number", { ascending: false }),
    supabase
      .from("columns")
      .select("name, position, detected_type, semantic_role, is_sensitive, profile")
      .eq("dataset_version_id", version.id)
      .eq("organization_id", org.id)
      .order("position"),
    anomalyId && /^[0-9a-f-]{36}$/i.test(anomalyId)
      ? supabase.from("anomalies").select("*").eq("id", anomalyId).eq("organization_id", org.id).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  const anomaly = anomalyResult.data as { code: string; title?: string | null; row_indices?: number[] | null } | null

  const columns = (cols ?? []).map((c) => {
    const profile = (c.profile ?? {}) as { missing_rate?: number; histogram?: { counts?: number[] } | null }
    return {
      name: c.name,
      type: c.detected_type,
      role: c.semantic_role,
      sensitive: c.is_sensitive,
      missingRate: profile.missing_rate ?? null,
      histogram: profile.histogram?.counts ?? null,
    }
  })

  return (
    <div className="mx-auto flex w-full max-w-[1600px] min-w-0 flex-col gap-4 px-4 py-6 sm:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/projets/${projectId}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeftIcon className="size-4" />
          Jeux de données
        </Link>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-xl font-semibold tracking-tight">{dataset.name}</h2>
            <QualityPill score={version.quality_score ?? dataset.quality_score} />
          </div>
          <p className="text-sm text-muted-foreground">
            {formatNumber(version.row_count ?? 0)} lignes · {version.column_count} colonnes · version {version.version_number} du{" "}
            {formatDateTime(version.created_at)}
            {version.note ? ` — ${version.note}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <VersionSelect
            versions={(versions ?? []).map((v) => ({ id: v.id, label: `Version ${v.version_number}${v.note ? ` — ${v.note}` : ""}` }))}
            current={version.id}
          />
          <Link href={`/projets/${projectId}/audit?jeu=${datasetId}`} className={cn(buttonVariants({ variant: "outline" }), "h-9")}>
            <ShieldCheckIcon data-icon="inline-start" />
            Voir l&apos;audit
          </Link>
        </div>
      </div>
      <GridSection
        datasetId={datasetId}
        versionId={version.id}
        columns={columns}
        rowIndices={anomaly?.row_indices ?? null}
        highlightLabel={anomaly ? `${anomaly.code} · ${anomaly.title ?? "lignes concernées"}` : undefined}
      />
    </div>
  )
}
