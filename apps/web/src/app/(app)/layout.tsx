import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { Suspense } from "react"

import { PaletteProvider } from "@/components/analysis/palette"
import { AppShell } from "@/components/app-shell/app-shell"
import { AppShellSkeleton } from "@/components/app-shell/app-shell-skeleton"
import { PlatformBanners } from "@/components/app-shell/platform-banners"
import type { ShellSession } from "@/components/app-shell/shell-context"
import { getAppContext } from "@/lib/auth"

export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

/** L'espace connecté dépend de la session : il est rendu à la demande. */
export const instant = false

async function AuthedShell({ children }: { children: React.ReactNode }) {
  const ctx = await getAppContext()
  if (!ctx) redirect("/connexion?erreur=session")
  if (!ctx.org || !ctx.role) redirect("/organisation/nouvelle")

  const session: ShellSession = {
    user: { fullName: ctx.user.fullName, email: ctx.user.email, isSuperAdmin: ctx.user.isSuperAdmin },
    org: {
      id: ctx.org.id,
      name: ctx.org.name,
      logoUrl: ctx.org.logoUrl,
      planName: ctx.org.planName,
      subscriptionStatus: ctx.org.subscriptionStatus,
      periodEnd: ctx.org.periodEnd,
    },
    orgs: ctx.orgs.map((o) => ({ id: o.id, name: o.name, logoUrl: o.logoUrl, role: o.role })),
    role: ctx.role,
  }
  return (
    <AppShell session={session} banner={<PlatformBanners organizationId={ctx.org.id} role={ctx.role} />}>
      <PaletteProvider colors={ctx.org.brandPalette}>{children}</PaletteProvider>
    </AppShell>
  )
}

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <Suspense fallback={<AppShellSkeleton />}>
      <AuthedShell>{children}</AuthedShell>
    </Suspense>
  )
}
