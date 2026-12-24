import { Suspense } from "react"
import { connection } from "next/server"
import { DownloadIcon, FileTextIcon } from "lucide-react"

import { PaletteProvider } from "@/components/analysis/palette"
import { DashboardSkeleton } from "@/components/dashboards/dashboard-skeleton"
import { buttonVariants } from "@/components/ui/button"
import { formatDateTime } from "@/lib/format"
import { type ShareLink, resolveShare } from "@/lib/share"
import { createAdminClient } from "@/lib/supabase/admin"
import { cn } from "@/lib/utils"
import { PasswordGate } from "./password-gate"
import { InvalidShareLink, type SearchParams, SharedDashboard, SharedStory } from "./shared-content"

/**
 * Contenu partagé en lecture seule (tableau de bord ou rapport), via la table `share_links`.
 * Le jeton est résolu côté serveur (client service_role) : révocation, expiration et mot de
 * passe sont vérifiés avant tout accès ; les données ne sont lues que pour l'organisation
 * propriétaire du lien.
 */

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

  // Un code d'intégration ne s'ouvre que dans un site autorisé.
  if (share.state === "invalid" || share.link.embed) return <InvalidShareLink />
  if (share.state === "locked") return <PasswordGate token={token} organizationName={share.organizationName} />
  if (share.link.target_type === "report") return <SharedReport link={share.link} organizationName={share.organizationName} token={token} />
  return (
    <PaletteProvider colors={share.brandPalette}>
      {share.link.target_type === "story" ? (
        <SharedStory link={share.link} organizationName={share.organizationName} />
      ) : (
        <SharedDashboard link={share.link} organizationName={share.organizationName} searchParams={await searchParams} />
      )}
    </PaletteProvider>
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
