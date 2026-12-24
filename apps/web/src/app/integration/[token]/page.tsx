import type { Metadata } from "next"
import { Suspense } from "react"
import { connection } from "next/server"

import { PaletteProvider } from "@/components/analysis/palette"
import { DashboardSkeleton } from "@/components/dashboards/dashboard-skeleton"
import { ForceTheme } from "@/components/theme/force-theme"
import { InvalidShareLink, SharedDashboard, SharedStory } from "@/app/partage/[token]/shared-content"
import { resolveShare } from "@/lib/share"

export const metadata: Metadata = { title: "Contenu intégré", robots: { index: false, follow: false } }

/** Contenu affiché dans un autre site. Les sites autorisés sont imposés par l'en-tête posé dans proxy.ts. */
export default function EmbedPage({ params, searchParams }: PageProps<"/integration/[token]">) {
  return (
    <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
      <Suspense fallback={<DashboardSkeleton />}>
        <Embed params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  )
}

async function Embed({ params, searchParams }: PageProps<"/integration/[token]">) {
  const { token } = await params
  await connection()
  const share = await resolveShare(token)
  if (share.state !== "ok" || !share.link.embed) return <InvalidShareLink />
  return (
    <PaletteProvider colors={share.brandPalette}>
      <ForceTheme dark={share.link.embed_theme === "sombre"} />
      {share.link.target_type === "story" ? (
        <SharedStory link={share.link} organizationName={share.organizationName} />
      ) : share.link.target_type === "dashboard" ? (
        <SharedDashboard link={share.link} organizationName={share.organizationName} searchParams={await searchParams} />
      ) : (
        <InvalidShareLink />
      )}
      <p className="mt-6 text-xs text-muted-foreground">
        Créé avec{" "}
        <a href="/" target="_blank" rel="noopener" className="font-medium text-foreground underline-offset-4 hover:underline">
          YomiReport
        </a>
      </p>
    </PaletteProvider>
  )
}
