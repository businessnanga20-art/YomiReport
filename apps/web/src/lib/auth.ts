import "server-only"

import { cookies } from "next/headers"
import { after } from "next/server"
import { redirect } from "next/navigation"
import { cache } from "react"

import { createClient } from "@/lib/supabase/server"

export const ORG_COOKIE = "yomi_org"

import { ROLE_LABELS, type Role, canEdit } from "@/lib/roles"

export { ROLE_LABELS, canEdit, type Role }

export type OrgSummary = {
  id: string
  name: string
  slug: string
  logoUrl: string | null
  brandColor: string | null
  brandPalette: string[]
  brandFooter: string | null
  country: string
  defaultCurrency: string
  dataRetentionDays: number
  status: "actif" | "suspendu"
  role: Role
  planCode: string | null
  planName: string | null
  subscriptionStatus: "essai" | "actif" | "expire" | "suspendu" | null
  periodEnd: string | null
}

export type SessionUser = {
  id: string
  email: string
  fullName: string | null
  isSuperAdmin: boolean
}

export type AppContext = {
  user: SessionUser
  orgs: OrgSummary[]
  org: OrgSummary | null
  role: Role | null
}

/** Utilisateur connecté (vérifié auprès de Supabase), ou null. Mis en cache pour la requête. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createClient()
  const { data, error } = await supabase.auth.getUser()
  if (error || !data.user) return null

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, is_super_admin, status, last_seen_at")
    .eq("id", data.user.id)
    .maybeSingle()

  if (profile?.status === "suspendu") return null

  // « Actifs sur 7 / 30 jours » (/admin) : dernière visite, mise à jour au plus une fois par heure.
  const lastSeen = profile?.last_seen_at ? new Date(profile.last_seen_at).getTime() : 0
  if (profile && Date.now() - lastSeen > 60 * 60 * 1000) {
    const userId = data.user.id
    after(async () => {
      await supabase.from("profiles").update({ last_seen_at: new Date().toISOString() }).eq("id", userId)
    })
  }

  return {
    id: data.user.id,
    email: data.user.email ?? "",
    fullName: profile?.full_name ?? null,
    isSuperAdmin: Boolean(profile?.is_super_admin),
  }
})

/** Contexte complet : utilisateur, organisations, organisation courante et rôle. */
export const getAppContext = cache(async (): Promise<AppContext | null> => {
  const user = await getSessionUser()
  if (!user) return null

  const supabase = await createClient()
  const { data: memberships } = await supabase
    .from("memberships")
    .select(
      "role, organizations ( id, name, slug, logo_url, brand_color, brand_palette, brand_footer, country, default_currency, data_retention_days, status )"
    )
    .eq("user_id", user.id)

  const orgIds = (memberships ?? [])
    .map((m) => (m.organizations as unknown as { id: string } | null)?.id)
    .filter(Boolean) as string[]

  const [{ data: subs }, { data: plans }] = await Promise.all([
    orgIds.length
      ? supabase
          .from("subscriptions")
          .select("organization_id, plan_code, status, current_period_end")
          .in("organization_id", orgIds)
      : Promise.resolve({ data: [] as never[] }),
    supabase.from("plans").select("code, name"),
  ])

  const orgs: OrgSummary[] = (memberships ?? [])
    .map((m) => {
      const o = m.organizations as unknown as Record<string, unknown> | null
      if (!o) return null
      const sub = (subs ?? []).find((s) => s.organization_id === o.id)
      return {
        id: o.id as string,
        name: o.name as string,
        slug: o.slug as string,
        logoUrl: (o.logo_url as string | null) ?? null,
        brandColor: (o.brand_color as string | null) ?? null,
        brandPalette: (o.brand_palette as string[] | null) ?? [],
        brandFooter: (o.brand_footer as string | null) ?? null,
        country: o.country as string,
        defaultCurrency: o.default_currency as string,
        dataRetentionDays: o.data_retention_days as number,
        status: o.status as OrgSummary["status"],
        role: m.role as Role,
        planCode: sub?.plan_code ?? null,
        planName: (plans ?? []).find((p) => p.code === sub?.plan_code)?.name ?? null,
        subscriptionStatus: (sub?.status as OrgSummary["subscriptionStatus"]) ?? null,
        periodEnd: sub?.current_period_end ?? null,
      } satisfies OrgSummary
    })
    .filter((o): o is OrgSummary => o !== null)
    .sort((a, b) => a.name.localeCompare(b.name, "fr"))

  const wanted = (await cookies()).get(ORG_COOKIE)?.value
  const org = orgs.find((o) => o.id === wanted) ?? orgs[0] ?? null

  return { user, orgs, org, role: org?.role ?? null }
})

/** Exige un utilisateur connecté ; sinon redirige vers la connexion. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser()
  if (!user) redirect("/connexion?erreur=session")
  return user
}

/**
 * Exige le super-administrateur de la plateforme. Toute page ou action de
 * /admin commence par cet appel (les droits sont aussi vérifiés par la RLS).
 */
export async function requireSuperAdmin(): Promise<SessionUser> {
  const user = await getSessionUser()
  if (!user) redirect("/connexion?erreur=session&suite=/admin")
  if (!user.isSuperAdmin) redirect("/projets?acces=refuse")
  return user
}

/** Exige une organisation courante (et éventuellement un rôle). */
export async function requireOrg(roles?: Role[]): Promise<AppContext & { org: OrgSummary; role: Role }> {
  const ctx = await getAppContext()
  if (!ctx) redirect("/connexion?erreur=session")
  if (!ctx.org || !ctx.role) redirect("/organisation/nouvelle")
  if (roles && !roles.includes(ctx.role)) redirect("/projets?acces=refuse")
  return ctx as AppContext & { org: OrgSummary; role: Role }
}
