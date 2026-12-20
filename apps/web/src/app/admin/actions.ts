"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import { type ActionResult, fail, fromZodError, translateError } from "@/lib/action-result"
import { requireSuperAdmin } from "@/lib/auth"
import { announcementSchema, maintenanceSchema, planSettingsSchema, platformSettingsSchema } from "@/lib/billing-schemas"
import { sendEmail } from "@/lib/email"
import { formatDate } from "@/lib/format"
import { issueInvoice, notifyOrgAdmins } from "@/lib/invoices"
import type { Json } from "@/lib/supabase/database.types"
import { createAdminClient } from "@/lib/supabase/admin"
import { siteUrl } from "@/lib/supabase/env"
import { createClient } from "@/lib/supabase/server"

const uuid = z.string().uuid()
const DAY = 24 * 60 * 60 * 1000

/** Journalise une action d'administration (organisation facultative). */
async function logAdmin(action: string, opts: { orgId?: string | null; entity?: string; targetId?: string; details?: Json } = {}) {
  const supabase = await createClient()
  await supabase.rpc("log_activity", {
    org_id: (opts.orgId ?? null) as unknown as string,
    action_name: action,
    entity_name: opts.entity,
    target_id: opts.targetId,
    extra: opts.details ?? {},
  })
}

function refresh(...paths: string[]) {
  for (const p of paths) revalidatePath(p)
}

// -----------------------------------------------------------------------------
// Utilisateurs
// -----------------------------------------------------------------------------

export async function setUserSuspendedAction(userId: string, suspended: boolean): Promise<ActionResult> {
  if (!uuid.safeParse(userId).success) return fail("Utilisateur introuvable.")
  const me = await requireSuperAdmin()
  if (userId === me.id) return fail("Vous ne pouvez pas suspendre votre propre compte.")

  const admin = createAdminClient()
  const { error } = await admin.from("profiles").update({ status: suspended ? "suspendu" : "actif" }).eq("id", userId)
  if (error) return fail(translateError(error.message))
  // Bloque aussi la connexion côté Supabase Auth (sessions existantes refusées par la RLS).
  await admin.auth.admin.updateUserById(userId, { ban_duration: suspended ? "876000h" : "none" })

  await logAdmin(suspended ? "admin.user_suspended" : "admin.user_reactivated", { entity: "profiles", targetId: userId })
  refresh("/admin/utilisateurs")
  return { ok: true, message: suspended ? "Compte suspendu." : "Compte réactivé." }
}

export async function sendPasswordResetAction(userId: string): Promise<ActionResult> {
  if (!uuid.safeParse(userId).success) return fail("Utilisateur introuvable.")
  await requireSuperAdmin()
  const admin = createAdminClient()
  const { data } = await admin.auth.admin.getUserById(userId)
  const email = data.user?.email
  if (!email) return fail("Ce compte n'a pas d'adresse e-mail.")

  // E-mail envoyé par Supabase Auth (même parcours que « Mot de passe oublié »).
  const supabase = await createClient()
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${siteUrl()}/auth/confirmer?suite=${encodeURIComponent("/nouveau-mot-de-passe")}`,
  })
  if (error) return fail(translateError(error.message))
  await logAdmin("admin.user_password_reset", { entity: "profiles", targetId: userId })
  return { ok: true, message: `E-mail de réinitialisation envoyé à ${email}.` }
}

/** Renvoie l'e-mail de confirmation d'un compte jamais confirmé. */
export async function resendSignupConfirmationAction(userId: string): Promise<ActionResult> {
  if (!uuid.safeParse(userId).success) return fail("Utilisateur introuvable.")
  await requireSuperAdmin()
  const admin = createAdminClient()
  const { data } = await admin.auth.admin.getUserById(userId)
  if (!data.user?.email) return fail("Ce compte n'a pas d'adresse e-mail.")
  if (data.user.email_confirmed_at) return fail("Ce compte est déjà confirmé.")
  const supabase = await createClient()
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: data.user.email,
    options: { emailRedirectTo: `${siteUrl()}/auth/confirmer` },
  })
  if (error) return fail(translateError(error.message))
  await logAdmin("admin.user_confirmation_resent", { entity: "profiles", targetId: userId })
  return { ok: true, message: "E-mail de confirmation renvoyé." }
}

/** Prolonge une invitation de 7 jours et renvoie le lien par e-mail. */
export async function resendInvitationAction(invitationId: string): Promise<ActionResult> {
  if (!uuid.safeParse(invitationId).success) return fail("Invitation introuvable.")
  await requireSuperAdmin()
  const admin = createAdminClient()
  const { data: inv, error } = await admin
    .from("invitations")
    .update({ expires_at: new Date(Date.now() + 7 * DAY).toISOString() })
    .eq("id", invitationId)
    .is("accepted_at", null)
    .select("email, token, organization_id, organizations ( name )")
    .maybeSingle()
  if (error) return fail(translateError(error.message))
  if (!inv) return fail("Cette invitation a déjà été acceptée ou n'existe plus.")
  const orgName = (inv.organizations as unknown as { name: string } | null)?.name ?? "une organisation"

  const sent = await sendEmail({
    to: inv.email,
    subject: `Invitation à rejoindre ${orgName} sur YomiReport`,
    text: [
      "Bonjour,",
      "",
      `Vous êtes invité(e) à rejoindre « ${orgName} » sur YomiReport.`,
      `Ouvrez ce lien pour accepter l'invitation (valable 7 jours) : ${siteUrl()}/invitation/${inv.token}`,
      "",
      "L'équipe YomiReport",
    ].join("\n"),
  })
  await logAdmin("admin.invitation_resent", { orgId: inv.organization_id, entity: "invitations", targetId: invitationId })
  refresh("/admin/utilisateurs")
  return {
    ok: true,
    message: sent.sent
      ? "Invitation renvoyée et prolongée de 7 jours."
      : "Invitation prolongée de 7 jours. Aucun service d'e-mail n'est configuré : transmettez le lien vous-même.",
  }
}

// -----------------------------------------------------------------------------
// Organisations
// -----------------------------------------------------------------------------

const changePlanSchema = z.object({
  orgId: uuid,
  planCode: z.string().regex(/^[a-z_]+$/, "Choisissez une formule."),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Indiquez une date d'échéance."),
})

export async function changeOrgPlanAction(input: unknown): Promise<ActionResult> {
  const parsed = changePlanSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  await requireSuperAdmin()
  const { orgId, planCode, endDate } = parsed.data
  const end = new Date(`${endDate}T23:59:59Z`)
  if (end.getTime() <= Date.now()) return fail("L'échéance doit être dans le futur.", { endDate: "Date future attendue." })

  const supabase = await createClient()
  const values = {
    plan_code: planCode,
    status: planCode === "gratuit" ? "essai" : "actif",
    current_period_end: end.toISOString(),
  }
  const { data: existing } = await supabase.from("subscriptions").select("id").eq("organization_id", orgId).maybeSingle()
  const { error } = existing
    ? await supabase.from("subscriptions").update(values).eq("id", existing.id)
    : await supabase.from("subscriptions").insert({ organization_id: orgId, ...values })
  if (error) return fail(translateError(error.message))

  await logAdmin("admin.org_plan_changed", { orgId, entity: "subscriptions", details: { plan: planCode, echeance: endDate } })
  refresh("/admin/organisations", `/admin/organisations/${orgId}`)
  return { ok: true, message: `Formule mise à jour, valable jusqu'au ${formatDate(end)}.` }
}

export async function extendOrgAction(orgId: string, days: number): Promise<ActionResult> {
  if (!uuid.safeParse(orgId).success || !Number.isInteger(days) || days < 1 || days > 3660) return fail("Requête invalide.")
  await requireSuperAdmin()
  const supabase = await createClient()
  const { data: sub } = await supabase
    .from("subscriptions")
    .select("id, plan_code, status, current_period_end")
    .eq("organization_id", orgId)
    .maybeSingle()
  if (!sub) return fail("Cette organisation n'a pas d'abonnement : changez d'abord sa formule.")
  const base = Math.max(Date.now(), new Date(sub.current_period_end).getTime())
  const end = new Date(base + days * DAY)
  const { error } = await supabase
    .from("subscriptions")
    .update({
      current_period_end: end.toISOString(),
      status: sub.status === "suspendu" ? "suspendu" : sub.plan_code === "gratuit" ? "essai" : "actif",
    })
    .eq("id", sub.id)
  if (error) return fail(translateError(error.message))
  await logAdmin("admin.org_extended", { orgId, entity: "subscriptions", details: { jours: days } })
  refresh("/admin/organisations", `/admin/organisations/${orgId}`)
  return { ok: true, message: `Abonnement prolongé jusqu'au ${formatDate(end)}.` }
}

export async function setOrgSuspendedAction(orgId: string, suspended: boolean): Promise<ActionResult> {
  if (!uuid.safeParse(orgId).success) return fail("Organisation introuvable.")
  await requireSuperAdmin()
  const admin = createAdminClient()
  const { error } = await admin.from("organizations").update({ status: suspended ? "suspendu" : "actif" }).eq("id", orgId)
  if (error) return fail(translateError(error.message))

  // Suspendue = lecture seule (abonnement suspendu) ; les données ne sont jamais supprimées.
  const { data: sub } = await admin
    .from("subscriptions")
    .select("id, plan_code, current_period_end")
    .eq("organization_id", orgId)
    .maybeSingle()
  if (sub) {
    const expired = new Date(sub.current_period_end).getTime() < Date.now()
    await admin
      .from("subscriptions")
      .update({ status: suspended ? "suspendu" : expired ? "expire" : sub.plan_code === "gratuit" ? "essai" : "actif" })
      .eq("id", sub.id)
  }
  await logAdmin(suspended ? "admin.org_suspended" : "admin.org_reactivated", { orgId, entity: "organizations", targetId: orgId })
  refresh("/admin/organisations", `/admin/organisations/${orgId}`)
  return { ok: true, message: suspended ? "Organisation suspendue (lecture seule)." : "Organisation réactivée." }
}

/** Supprime récursivement le dossier {orgId}/ d'un bucket (service_role). */
async function removeFolder(bucket: string, prefix: string): Promise<number> {
  const admin = createAdminClient()
  let removed = 0
  const { data: entries } = await admin.storage.from(bucket).list(prefix, { limit: 1000 })
  const files: string[] = []
  for (const entry of entries ?? []) {
    const path = `${prefix}/${entry.name}`
    if (entry.id === null) removed += await removeFolder(bucket, path)
    else files.push(path)
  }
  for (let i = 0; i < files.length; i += 100) {
    const { data } = await admin.storage.from(bucket).remove(files.slice(i, i + 100))
    removed += data?.length ?? 0
  }
  return removed
}

const deleteOrgSchema = z.object({ orgId: uuid, confirmName: z.string().trim().min(1, "Saisissez le nom exact.") })

export async function deleteOrgAction(input: unknown): Promise<ActionResult> {
  const parsed = deleteOrgSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  await requireSuperAdmin()
  const admin = createAdminClient()
  const { orgId, confirmName } = parsed.data
  const { data: org } = await admin.from("organizations").select("id, name").eq("id", orgId).maybeSingle()
  if (!org) return fail("Organisation introuvable.")
  if (org.name.trim() !== confirmName) {
    return fail("Le nom saisi ne correspond pas : suppression annulée.", { confirmName: "Nom différent de celui de l'organisation." })
  }

  let files = 0
  for (const bucket of ["datasets", "reports", "branding", "invoices"]) {
    files += await removeFolder(bucket, orgId)
  }
  const { error } = await admin.from("organizations").delete().eq("id", orgId)
  if (error) return fail(translateError(error.message))

  await logAdmin("admin.org_deleted", { entity: "organizations", targetId: orgId, details: { nom: org.name, fichiers: files } })
  revalidatePath("/admin/organisations")
  redirect("/admin/organisations?supprimee=1")
}

// -----------------------------------------------------------------------------
// Paiements
// -----------------------------------------------------------------------------

export async function confirmPaymentAction(paymentId: string): Promise<ActionResult> {
  if (!uuid.safeParse(paymentId).success) return fail("Paiement introuvable.")
  await requireSuperAdmin()
  const supabase = await createClient()
  const { error } = await supabase.rpc("confirm_payment", { payment_id: paymentId })
  if (error) return fail(translateError(error.message))

  const invoice = await issueInvoice(paymentId)
  refresh("/admin/paiements", "/admin")
  return {
    ok: true,
    message: invoice.ok
      ? "Paiement validé : abonnement activé et facture émise."
      : `Paiement validé et abonnement activé. ${invoice.error} Réessayez la génération depuis la liste.`,
  }
}

export async function retryInvoiceAction(paymentId: string): Promise<ActionResult> {
  if (!uuid.safeParse(paymentId).success) return fail("Paiement introuvable.")
  await requireSuperAdmin()
  const invoice = await issueInvoice(paymentId)
  refresh("/admin/paiements")
  return invoice.ok ? { ok: true, message: "Facture générée." } : fail(invoice.error)
}

export async function rejectPaymentAction(paymentId: string, reason: string): Promise<ActionResult> {
  if (!uuid.safeParse(paymentId).success) return fail("Paiement introuvable.")
  const cleanReason = String(reason ?? "").trim().slice(0, 500)
  if (cleanReason.length < 3) return fail("Indiquez le motif du refus : il sera visible par le client.")
  await requireSuperAdmin()
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("reject_payment", { payment_id: paymentId, reason: cleanReason })
  if (error) return fail(translateError(error.message))
  const orgId = (data as unknown as { organization_id?: string } | null)?.organization_id
  if (orgId) {
    await notifyOrgAdmins(orgId, {
      subject: "Votre paiement YomiReport n'a pas pu être validé",
      text: [
        "Bonjour,",
        "",
        "Le paiement Orange Money que vous avez déclaré n'a pas pu être validé.",
        `Motif : ${cleanReason}`,
        "",
        `Vous pouvez déclarer un nouveau paiement depuis la page Abonnement : ${siteUrl()}/abonnement`,
        "",
        "L'équipe YomiReport",
      ].join("\n"),
    })
  }
  refresh("/admin/paiements", "/admin")
  return { ok: true, message: "Paiement refusé. Le client en est informé sur sa page Abonnement." }
}

// -----------------------------------------------------------------------------
// Réglages : formules, plateforme, maintenance, annonces
// -----------------------------------------------------------------------------

export async function updatePlanAction(input: unknown): Promise<ActionResult> {
  const parsed = planSettingsSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  await requireSuperAdmin()
  const v = parsed.data
  const supabase = await createClient()
  const { data: current } = await supabase.from("plans").select("limits").eq("code", v.code).maybeSingle()
  if (!current) return fail("Formule introuvable.")

  const limits: Record<string, unknown> = { ...((current.limits as Record<string, unknown>) ?? {}) }
  const setNum = (key: string, value: number | null) => {
    if (value === null) delete limits[key]
    else limits[key] = value
  }
  if (v.code === "gratuit") setNum("trial_days", v.trialDays)
  setNum("users", v.users)
  setNum("files_per_month", v.filesPerMonth)
  setNum("max_rows_per_file", v.maxRowsPerFile)
  setNum("max_file_mb", v.maxFileMb)
  setNum("ai_questions_per_month", v.aiQuestionsPerMonth)
  setNum("storage_bytes", v.storageMb === null ? null : v.storageMb * 1024 * 1024)
  limits.kobo = v.kobo
  limits.script_export = v.scriptExport
  limits.custom_logo = v.customLogo

  const { error } = await supabase
    .from("plans")
    .update({
      name: v.name,
      currency: v.currency,
      active: v.code === "gratuit" ? true : v.active,
      price_monthly: v.code === "gratuit" ? 0 : v.priceMonthly,
      price_quarterly: v.code === "gratuit" ? 0 : v.priceQuarterly,
      price_yearly: v.code === "gratuit" ? 0 : v.priceYearly,
      limits: limits as NonNullable<Json>,
    })
    .eq("code", v.code)
  if (error) return fail(translateError(error.message))
  await logAdmin("admin.plan_updated", { entity: "plans", details: { formule: v.code } })
  refresh("/admin/reglages", "/abonnement", "/tarifs")
  return { ok: true, message: `Formule « ${v.name} » enregistrée.` }
}

export async function updatePlatformSettingsAction(input: unknown): Promise<ActionResult> {
  const parsed = platformSettingsSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  await requireSuperAdmin()
  const v = parsed.data
  const supabase = await createClient()
  const { error } = await supabase
    .from("platform_settings")
    .update({
      orange_money_number: v.orangeMoneyNumber || null,
      orange_money_holder: v.orangeMoneyHolder || null,
      exchange_rates: { GNF: 1, XOF: v.rateXof, EUR: v.rateEur, USD: v.rateUsd },
      ai_cost_alert_usd: v.aiCostAlertUsd,
      invoice_issuer_name: v.invoiceIssuerName,
      invoice_issuer_details: v.invoiceIssuerDetails || null,
    })
    .eq("id", true)
  if (error) return fail(translateError(error.message))
  await logAdmin("admin.settings_updated", { entity: "platform_settings" })
  refresh("/admin/reglages", "/abonnement")
  return { ok: true, message: "Réglages enregistrés." }
}

export async function setMaintenanceAction(input: unknown): Promise<ActionResult> {
  const parsed = maintenanceSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  await requireSuperAdmin()
  const supabase = await createClient()
  const { error } = await supabase
    .from("platform_settings")
    .update({ maintenance_mode: parsed.data.enabled, maintenance_message: parsed.data.message || null })
    .eq("id", true)
  if (error) return fail(translateError(error.message))
  await logAdmin(parsed.data.enabled ? "admin.maintenance_on" : "admin.maintenance_off", { entity: "platform_settings" })
  refresh("/admin/reglages")
  return {
    ok: true,
    message: parsed.data.enabled
      ? "Mode maintenance activé (effectif sous 30 secondes). Vous seul gardez l'accès."
      : "Mode maintenance désactivé.",
  }
}

export async function createAnnouncementAction(input: unknown): Promise<ActionResult> {
  const parsed = announcementSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  await requireSuperAdmin()
  const v = parsed.data
  const supabase = await createClient()
  const { error } = await supabase.from("announcements").insert({
    message: v.message,
    level: v.level,
    starts_at: v.startsAt ? new Date(v.startsAt).toISOString() : new Date().toISOString(),
    ends_at: v.endsAt ? new Date(v.endsAt).toISOString() : null,
    active: true,
  })
  if (error) return fail(translateError(error.message))
  await logAdmin("admin.announcement_created", { entity: "announcements" })
  refresh("/admin/reglages")
  return { ok: true, message: "Annonce publiée dans le bandeau." }
}

export async function setAnnouncementActiveAction(id: string, active: boolean): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return fail("Annonce introuvable.")
  await requireSuperAdmin()
  const supabase = await createClient()
  const { error } = await supabase.from("announcements").update({ active }).eq("id", id)
  if (error) return fail(translateError(error.message))
  refresh("/admin/reglages")
  return { ok: true, message: active ? "Annonce réactivée." : "Annonce masquée." }
}

export async function deleteAnnouncementAction(id: string): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return fail("Annonce introuvable.")
  await requireSuperAdmin()
  const supabase = await createClient()
  const { error } = await supabase.from("announcements").delete().eq("id", id)
  if (error) return fail(translateError(error.message))
  await logAdmin("admin.announcement_deleted", { entity: "announcements", targetId: id })
  refresh("/admin/reglages")
  return { ok: true, message: "Annonce supprimée." }
}
