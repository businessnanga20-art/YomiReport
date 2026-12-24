"use server"

import { cookies } from "next/headers"
import { redirect } from "next/navigation"

import { type ActionResult, fail, fromZodError, translateError } from "@/lib/action-result"
import { ORG_COOKIE, getAppContext, requireUser } from "@/lib/auth"
import { finalizeOnboarding } from "@/lib/onboarding"
import { siteUrl } from "@/lib/supabase/env"
import { createClient } from "@/lib/supabase/server"
import {
  forgotPasswordSchema,
  newPasswordSchema,
  organizationCreateSchema,
  safeNext,
  signInSchema,
  signUpSchema,
} from "@/lib/validation"

const ORG_COOKIE_OPTIONS = {
  path: "/",
  sameSite: "lax" as const,
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  maxAge: 60 * 60 * 24 * 365,
}

export async function signInAction(input: unknown, next?: string): Promise<ActionResult> {
  const parsed = signInSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword(parsed.data)
  if (error) return fail(translateError(error.message))

  // Dernière connexion et nombre de connexions (vue Utilisateurs de /admin).
  await supabase.rpc("record_sign_in")

  // Inscription confirmée mais organisation pas encore créée : on termine.
  try {
    await finalizeOnboarding()
  } catch {
    /* sans blocage : l'utilisateur pourra créer son organisation */
  }
  redirect(safeNext(next))
}

export async function signUpAction(input: unknown): Promise<ActionResult<{ needsConfirmation: boolean }>> {
  const parsed = signUpSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  const v = parsed.data

  const invited = Boolean(v.invitationToken)
  if (!invited && !v.organizationName) {
    return fail("Certains champs sont à corriger.", {
      organizationName: "Indiquez le nom de votre organisation.",
    })
  }

  const next = invited ? `/invitation/${encodeURIComponent(v.invitationToken!)}` : "/projets"
  const supabase = await createClient()
  const { data, error } = await supabase.auth.signUp({
    email: v.email,
    password: v.password,
    options: {
      emailRedirectTo: `${siteUrl()}/auth/confirmer?suite=${encodeURIComponent(next)}`,
      data: {
        full_name: v.fullName,
        pending_org: invited
          ? null
          : { name: v.organizationName, country: v.country, currency: v.currency },
      },
    },
  })
  if (error) return fail(translateError(error.message))

  // Supabase renvoie un utilisateur sans identité quand l'adresse existe déjà.
  if (data.user && data.user.identities && data.user.identities.length === 0) {
    return fail(translateError("User already registered"))
  }

  if (data.session) {
    await finalizeOnboarding()
    redirect(next)
  }
  return { ok: true, data: { needsConfirmation: true } }
}

export async function forgotPasswordAction(input: unknown): Promise<ActionResult> {
  const parsed = forgotPasswordSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)

  const supabase = await createClient()
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${siteUrl()}/auth/confirmer?suite=${encodeURIComponent("/nouveau-mot-de-passe")}`,
  })
  // Réponse identique que le compte existe ou non (pas de fuite d'information),
  // sauf limite de débit.
  if (error && /rate|too many/i.test(error.message)) return fail(translateError(error.message))
  return { ok: true }
}

export async function updatePasswordAction(input: unknown): Promise<ActionResult> {
  const parsed = newPasswordSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  await requireUser()

  const supabase = await createClient()
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password })
  if (error) return fail(translateError(error.message))
  redirect("/projets?mot_de_passe=modifie")
}

export async function signOutAction(): Promise<void> {
  const supabase = await createClient()
  await supabase.auth.signOut()
  ;(await cookies()).delete(ORG_COOKIE)
  redirect("/connexion")
}

export async function acceptInvitationAction(token: string): Promise<ActionResult> {
  await requireUser()
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("accept_invitation", { invite_token: token })
  if (error) return fail(translateError(error.message))
  ;(await cookies()).set(ORG_COOKIE, data as string, ORG_COOKIE_OPTIONS)
  redirect("/projets?bienvenue=1")
}

export async function createOrganizationAction(input: unknown): Promise<ActionResult> {
  const parsed = organizationCreateSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  await requireUser()

  const supabase = await createClient()
  const { data, error } = await supabase.rpc("create_organization", {
    org_name: parsed.data.name,
    org_country: parsed.data.country,
    org_currency: parsed.data.currency,
  })
  if (error) return fail(translateError(error.message))
  ;(await cookies()).set(ORG_COOKIE, data as string, ORG_COOKIE_OPTIONS)
  redirect("/projets")
}

export async function switchOrganizationAction(organizationId: string): Promise<ActionResult> {
  const ctx = await getAppContext()
  if (!ctx) redirect("/connexion?erreur=session")
  if (!ctx.orgs.some((o) => o.id === organizationId)) {
    return fail("Vous n'êtes pas membre de cette organisation.")
  }
  ;(await cookies()).set(ORG_COOKIE, organizationId, ORG_COOKIE_OPTIONS)
  redirect("/projets")
}
