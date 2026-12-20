import "server-only"

import { cookies } from "next/headers"

import { ORG_COOKIE } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

type PendingOrg = { name?: string; country?: string; currency?: string }

/**
 * Termine l'inscription après confirmation de l'e-mail (ou immédiatement si la
 * confirmation est désactivée) : crée l'organisation demandée, avec son
 * administrateur et l'essai Gratuit de 14 jours. Sans effet si l'utilisateur
 * appartient déjà à une organisation.
 */
export async function finalizeOnboarding(): Promise<{ organizationId: string | null }> {
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  const user = data.user
  if (!user) return { organizationId: null }

  const pending = (user.user_metadata?.pending_org ?? null) as PendingOrg | null
  if (!pending?.name) return { organizationId: null }

  const { count } = await supabase
    .from("memberships")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)

  let organizationId: string | null = null
  if (!count) {
    const { data: orgId, error } = await supabase.rpc("create_organization", {
      org_name: pending.name,
      org_country: pending.country ?? "GN",
      org_currency: pending.currency ?? "GNF",
    })
    if (error) throw new Error(error.message)
    organizationId = orgId as string
    ;(await cookies()).set(ORG_COOKIE, organizationId, {
      path: "/",
      sameSite: "lax",
      httpOnly: true,
      maxAge: 60 * 60 * 24 * 365,
    })
  }

  await supabase.auth.updateUser({ data: { pending_org: null } })
  return { organizationId }
}
