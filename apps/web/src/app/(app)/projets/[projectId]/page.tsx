import Link from "next/link"
import { redirect } from "next/navigation"
import { AlertCircleIcon, DatabaseIcon, Loader2Icon, UploadIcon } from "lucide-react"

import { AutoRefresh } from "@/components/jobs/auto-refresh"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { formatNumber, formatRelative } from "@/lib/format"
import { getPlanState } from "@/lib/limits"
import { getProject } from "@/lib/projects"
import { createClient } from "@/lib/supabase/server"
import { domainLabel } from "@/lib/validation"
import { ImportWizard } from "./import-wizard"
import { KoboImportDialog } from "./kobo/kobo-import-dialog"
import { KoboUpdateButton } from "./kobo/kobo-update-button"
import { QualityPill } from "./quality-pill"

export default async function ProjectDataPage({ params }: PageProps<"/projets/[projectId]">) {
  const { projectId } = await params
  const { role, org, project } = await getProject(projectId)
  if (role === "viewer") redirect(`/projets/${projectId}/tableaux-de-bord`)

  const supabase = await createClient()
  const [{ data: datasets }, plan] = await Promise.all([
    supabase
      .from("datasets")
      .select("id, name, source, source_file_name, sheet_name, domain, row_count, column_count, quality_score, status, updated_at")
      .eq("project_id", projectId)
      .eq("organization_id", org.id)
      .order("created_at", { ascending: true }),
    getPlanState(org.id),
  ])
  const list = datasets ?? []
  const importing = list.some((d) => d.status === "import_en_cours")
  const maxMb = plan.limits.max_file_mb ?? 50
  const importButton = (
    <Button className="h-9 px-3.5" disabled={project.archived || plan.readOnly}>
      <UploadIcon data-icon="inline-start" />
      Importer un fichier
    </Button>
  )

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-8">
      {importing && <AutoRefresh intervalMs={4000} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">Jeux de données</h2>
        <div className="flex flex-wrap items-center gap-2">
          <KoboImportDialog projectId={projectId} disabled={project.archived || plan.readOnly} />
          <ImportWizard projectId={projectId} maxMb={maxMb} trigger={importButton} />
        </div>
      </div>
      {list.length === 0 ? (
        <EmptyState
          icon={UploadIcon}
          title="Aucun jeu de données"
          description="Importez un fichier Excel ou CSV : YomiReport détecte sa structure, puis lance un audit complet de la qualité."
        />
      ) : (
        <>
          <ul className="grid gap-4 md:grid-cols-2">
            {list.map((d) => (
              <li key={d.id} className="relative rounded-xl border bg-card p-5 shadow-soft transition-shadow hover:shadow-md">
                <div className="flex items-start gap-3">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-accent/10">
                    <DatabaseIcon className="size-4 text-brand-accent" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-semibold">
                      {d.status === "pret" ? (
                        <Link href={`/projets/${projectId}/donnees/${d.id}`} className="after:absolute after:inset-0">
                          {d.name}
                        </Link>
                      ) : (
                        d.name
                      )}
                    </h3>
                    <p className="truncate text-xs text-muted-foreground">
                      {d.source === "kobo" ? "KoboToolbox" : d.source_file_name}
                      {d.sheet_name ? ` · feuille « ${d.sheet_name} »` : ""}
                    </p>
                  </div>
                  {d.status === "pret" && <QualityPill score={d.quality_score} />}
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
                  {d.status === "import_en_cours" && (
                    <Badge variant="outline">
                      <Loader2Icon className="animate-spin" />
                      Import en cours
                    </Badge>
                  )}
                  {d.status === "erreur" && (
                    <Badge variant="destructive">
                      <AlertCircleIcon />
                      Échec de l&apos;import
                    </Badge>
                  )}
                  {d.row_count !== null && <span className="tabular-nums">{formatNumber(d.row_count)} lignes</span>}
                  {d.column_count !== null && <span className="tabular-nums">{d.column_count} colonnes</span>}
                  {d.domain && <span>{domainLabel(d.domain)}</span>}
                  <span className="ml-auto">Modifié {formatRelative(d.updated_at)}</span>
                  {d.source === "kobo" && d.status !== "import_en_cours" && (
                    <KoboUpdateButton
                      datasetId={d.id}
                      projectId={projectId}
                      disabled={project.archived || plan.readOnly}
                      className="relative z-10"
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
