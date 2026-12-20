import { Suspense } from "react"
import Link from "next/link"
import { connection } from "next/server"
import { DownloadIcon, FileTextIcon, LinkIcon } from "lucide-react"

import { DashboardSkeleton } from "@/components/dashboards/dashboard-skeleton"
import { SharedDashboardView } from "@/components/dashboards/shared-dashboard-view"
import { buttonVariants } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { cleanFilterState, computeWidgets, loadFilterOptions, parseSettings, sortWidgets, toWidgetRecord } from "@/lib/dashboards"
import { formatDateTime } from "@/lib/format"
import { loadSources } from "@/lib/indicators"
import { type ShareLink, resolveShare } from "@/lib/share"
import { createAdminClient } from "@/lib/supabase/admin"
import { cn } from "@/lib/utils"
import { PasswordGate } from "./password-gate"

/**
 * Contenu partagé en lecture seule (tableau de bord ou rapport), via la table `share_links`.
 * Le jeton est résolu côté serveur (client service_role) : révocation, expiration et mot de
 * passe sont vérifiés avant tout accès ; les données ne sont lues que pour l'organisation
 * propriétaire du lien.
 */

type SearchParams = Record<string, string | string[] | undefined>

export default function SharePage({ params, searchParams }: PageProps<"/partage/[token]">) {
  return (
    <div className="mx-auto w-full max-w-7xl flex-1 px-5 py-8 sm:px-8 sm:py-10">
      <Suspense fallback={<DashboardSkeleton />}>
        <SharedContentView params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

async function SharedContentView({ params, searchParams }: { params: PageProps<"/partage/[token]">["params"]; searchParams: Promise<SearchParams> }) {
  const { token } = await params
  await connection()
  const share = await resolveShare(token)

  if (share.state === "invalid") return <InvalidShareLink />
  if (share.state === "locked") return <PasswordGate token={token} organizationName={share.organizationName} />
  if (share.link.target_type === "report") return <SharedReport link={share.link} organizationName={share.organizationName} token={token} />
  return <SharedDashboard link={share.link} organizationName={share.organizationName} searchParams={await searchParams} />
}

function filtersFromSearch(sp: SearchParams) {
  const get = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined)
  const relative = get("periode")
  const start = get("du")
  const end = get("au")
  const values: Record<string, string> = {}
  for (const [k, v] of Object.entries(sp)) if (k.startsWith("f.") && typeof v === "string") values[k.slice(2)] = v
  return cleanFilterState({ period: relative ? { relative } : start || end ? { start: start ?? null, end: end ?? null } : null, values })
}

async function SharedDashboard({ link, organizationName, searchParams }: { link: ShareLink; organizationName: string; searchParams: SearchParams }) {
  const admin = createAdminClient()
  const { data: dashboard } = await admin
    .from("dashboards")
    .select("id, name, filters")
    .eq("id", link.target_id)
    .eq("organization_id", link.organization_id)
    .maybeSingle()
  if (!dashboard) return <InvalidShareLink />
  const { data: rows } = await admin
    .from("dashboard_widgets")
    .select("id, type, config, position")
    .eq("dashboard_id", dashboard.id)
    .eq("organization_id", link.organization_id)
  const widgets = sortWidgets((rows ?? []).map(toWidgetRecord))
  const stored = parseSettings(dashboard.filters)
  const settings = { ...stored, dataset_id: stored.dataset_id ?? widgets[0]?.config.dataset_id ?? null }
  const sources = await loadSources(link.organization_id, [...widgets.map((w) => w.config.dataset_id), ...(settings.dataset_id ? [settings.dataset_id] : [])])
  const filters = filtersFromSearch(searchParams)
  const [results, filterOptions] = await Promise.all([computeWidgets(widgets, sources, settings, filters), loadFilterOptions(settings, sources)])

  return (
    <section aria-labelledby="titre-partage" className="space-y-5">
      <div>
        <p className="text-sm text-muted-foreground">{organizationName}</p>
        <h1 id="titre-partage" className="mt-1 text-2xl font-semibold tracking-tight">
          {dashboard.name}
        </h1>
      </div>
      <SharedDashboardView widgets={widgets} results={results} filterOptions={filterOptions} filters={filters} />
    </section>
  )
}

async function SharedReport({ link, organizationName, token }: { link: ShareLink; organizationName: string; token: string }) {
  const admin = createAdminClient()
  const { data: report } = await admin
    .from("reports")
    .select("id, name, type, generated_at, last_file_path")
    .eq("id", link.target_id)
    .eq("organization_id", link.organization_id)
    .maybeSingle()
  if (!report) return <InvalidShareLink />
  return (
    <section aria-labelledby="titre-partage" className="mx-auto max-w-xl py-6">
      <div className="rounded-xl border bg-card p-6 shadow-soft">
        <div className="mb-5 flex size-11 items-center justify-center rounded-xl border bg-muted/40">
          <FileTextIcon className="size-5 text-primary" aria-hidden />
        </div>
        <p className="text-sm text-muted-foreground">{organizationName}</p>
        <h1 id="titre-partage" className="mt-1 text-2xl font-semibold tracking-tight">
          {report.name}
        </h1>
        {report.last_file_path ? (
          <>
            {report.generated_at && <p className="mt-2 text-sm text-muted-foreground">Généré le {formatDateTime(report.generated_at)}</p>}
            {/* Téléchargement via une redirection vers une adresse signée de courte durée. */}
            <a href={`/partage/${token}/fichier`} className={cn(buttonVariants({ variant: "default" }), "mt-6 h-10 px-4")}>
              <DownloadIcon data-icon="inline-start" />
              Télécharger le rapport
            </a>
          </>
        ) : (
          <p className="mt-4 rounded-lg border border-dashed px-4 py-5 text-center text-sm text-muted-foreground">Le rapport n&apos;a pas encore été généré.</p>
        )}
      </div>
    </section>
  )
}

function InvalidShareLink() {
  return (
    <div className="mx-auto max-w-xl py-10">
      <h1 className="sr-only">Lien de partage invalide ou expiré</h1>
      <EmptyState
        icon={LinkIcon}
        title="Lien de partage invalide ou expiré"
        description="Ce lien n'existe pas, a expiré ou a été désactivé par son propriétaire. Demandez un nouveau lien à la personne qui vous l'a envoyé."
        action={
          <Link href="/" className={cn(buttonVariants({ variant: "outline" }), "h-10 px-4")}>
            Découvrir YomiReport
          </Link>
        }
      />
    </div>
  )
}
