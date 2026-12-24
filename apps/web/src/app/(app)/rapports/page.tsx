import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { BookmarkIcon, DownloadIcon, FileSpreadsheetIcon, FileTextIcon, ShieldCheckIcon, PresentationIcon } from "lucide-react"

import { PageHeader } from "@/components/app-shell/app-shell"
import { PageSkeleton } from "@/components/app-shell/app-shell-skeleton"
import { REPORT_KIND_LABELS, periodLabel } from "@/components/reports/types"
import { Badge } from "@/components/ui/badge"
import { buttonVariants } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { formatDateTime } from "@/lib/format"
import { listOrgReports } from "@/lib/reports"
import { cn } from "@/lib/utils"

export const metadata: Metadata = { title: "Rapports" }

const ICONS = { pdf: FileTextIcon, excel: FileSpreadsheetIcon, presentation: PresentationIcon, audit: ShieldCheckIcon }

async function ReportsContent() {
  const { reports } = await listOrgReports()

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-8">
      <PageHeader
        title="Rapports"
        description="Tous les rapports de votre organisation, tous projets confondus. Créez-les et générez-les depuis l'onglet Rapports de chaque projet."
      />
      {reports.length === 0 ? (
        <EmptyState
          icon={FileTextIcon}
          title="Aucun rapport pour le moment"
          description="Ouvrez un projet puis son onglet « Rapports » pour créer un rapport PDF, Excel ou d'audit."
          action={
            <Link href="/projets" className={cn(buttonVariants({ variant: "default" }), "h-9")}>
              Voir les projets
            </Link>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card shadow-soft">
          <table className="w-full text-sm">
            <caption className="sr-only">Rapports de l&apos;organisation</caption>
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Rapport
                </th>
                <th scope="col" className="hidden px-4 py-2.5 font-medium md:table-cell">
                  Projet
                </th>
                <th scope="col" className="hidden px-4 py-2.5 font-medium lg:table-cell">
                  Période
                </th>
                <th scope="col" className="hidden px-4 py-2.5 font-medium sm:table-cell">
                  Dernière génération
                </th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">
                  <span className="sr-only">Téléchargement</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {reports.map((r) => {
                const Icon = ICONS[r.type]
                const lastPeriod = r.config.history?.[0]?.period_label
                return (
                  <tr key={r.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                        <div className="min-w-0">
                          <Link href={`/projets/${r.projectId}/rapports`} className="block truncate font-medium hover:underline">
                            {r.name}
                          </Link>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            <Badge variant="outline">{REPORT_KIND_LABELS[r.type]}</Badge>
                            {r.template && (
                              <Badge variant="data">
                                <BookmarkIcon />
                                Modèle
                              </Badge>
                            )}
                            <span className="text-xs text-muted-foreground md:hidden">{r.projectName}</span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="hidden px-4 py-3 text-muted-foreground md:table-cell">{r.projectName}</td>
                    <td className="hidden px-4 py-3 text-muted-foreground lg:table-cell">
                      {lastPeriod ?? (r.type === "audit" ? "—" : periodLabel(r.config.period))}
                    </td>
                    <td className="hidden px-4 py-3 text-muted-foreground tabular-nums sm:table-cell">
                      {r.generatedAt ? formatDateTime(r.generatedAt) : "Jamais généré"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {r.lastFilePath ? (
                        <a
                          href={`/api/rapports/${r.id}`}
                          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-8")}
                          aria-label={`Télécharger ${r.name}`}
                        >
                          <DownloadIcon data-icon="inline-start" />
                          <span className="hidden sm:inline">Télécharger</span>
                        </a>
                      ) : (
                        <span className="text-xs text-muted-foreground">Pas de fichier</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default function ReportsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ReportsContent />
    </Suspense>
  )
}
