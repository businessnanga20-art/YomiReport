import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader } from "@/components/app-shell/app-shell"
import { PageSkeleton } from "@/components/app-shell/app-shell-skeleton"
import { requireOrg } from "@/lib/auth"
import { isPast } from "@/lib/format"
import { getPlanState } from "@/lib/limits"
import { siteUrl } from "@/lib/supabase/env"
import { createClient } from "@/lib/supabase/server"
import { BrandKitCard } from "./brand-kit-card"
import { BrandingCard } from "./branding-card"
import { InvitationsCard } from "./invitations-card"
import { MembersCard } from "./members-card"
import { OrganizationForm } from "./organization-form"
import { DangerZoneCard, ExportCard } from "./privacy-card"

export const metadata: Metadata = { title: "Réglages" }

async function SettingsContent() {
  const { org, user } = await requireOrg(["org_admin"])
  const supabase = await createClient()
  const [{ data: members }, { data: invitations }, plan] = await Promise.all([
    supabase.rpc("organization_members", { org_id: org.id }),
    supabase
      .from("invitations")
      .select("id, email, role, token, expires_at, created_at")
      .eq("organization_id", org.id)
      .is("accepted_at", null)
      .order("created_at", { ascending: false }),
    getPlanState(org.id),
  ])
  const brandingAllowed = Boolean(plan.limits.custom_logo)

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-8 sm:px-8">
      <PageHeader title="Réglages" description="Identité de l'organisation, conservation des données et membres de l'équipe." />
      <OrganizationForm
        org={{
          name: org.name,
          country: org.country,
          defaultCurrency: org.defaultCurrency,
          brandColor: org.brandColor ?? "",
          dataRetentionDays: org.dataRetentionDays,
        }}
      />
      <BrandingCard logoUrl={org.logoUrl} allowed={brandingAllowed} orgName={org.name} />
      <BrandKitCard palette={org.brandPalette} footer={org.brandFooter ?? ""} allowed={brandingAllowed} />
      <MembersCard
        currentUserId={user.id}
        members={(members ?? []).map((m) => ({
          userId: m.user_id,
          fullName: m.full_name,
          email: m.email,
          role: m.role as "org_admin" | "analyst" | "viewer",
          joinedAt: m.joined_at,
          lastSeenAt: m.last_seen_at,
        }))}
        maxUsers={plan.limits.users ?? null}
      />
      <InvitationsCard
        invitations={(invitations ?? []).map((i) => ({
          id: i.id,
          email: i.email,
          role: i.role as "org_admin" | "analyst" | "viewer",
          link: `${siteUrl()}/invitation/${i.token}`,
          expiresAt: i.expires_at,
          expired: isPast(i.expires_at),
        }))}
      />
      <ExportCard retentionDays={org.dataRetentionDays} />
      <DangerZoneCard orgName={org.name} />
    </div>
  )
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={2} />}>
      <SettingsContent />
    </Suspense>
  )
}
