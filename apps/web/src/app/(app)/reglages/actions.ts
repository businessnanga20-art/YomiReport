"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { cookies } from "next/headers"
import { z } from "zod"

import { type ActionResult, fail, fromZodError, translateError } from "@/lib/action-result"
import { ORG_COOKIE, requireOrg } from "@/lib/auth"
import { checkLimit, checkWritable, hasFeature } from "@/lib/limits"
import { removeOrganizationStorage } from "@/lib/org-data"
import { createAdminClient } from "@/lib/supabase/admin"
import { siteUrl } from "@/lib/supabase/env"
import { createClient } from "@/lib/supabase/server"
import { invitationSchema, organizationSettingsSchema, profileSchema } from "@/lib/validation"

const LOGO_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }
const uuid = z.string().uuid()
const roleSchema = z.enum(["org_admin", "analyst", "viewer"])

function refresh() {
  revalidatePath("/reglages")
  revalidatePath("/", "layout")
}

export async function updateOrganizationAction(input: unknown): Promise<ActionResult> {
  const parsed = organizationSettingsSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  const { org, role } = await requireOrg()
  if (role !== "org_admin") return fail("Seul un administrateur peut modifier ces réglages.")
  const writable = await checkWritable(org.id)
  if (!writable.ok) return fail(writable.message)

  const v = parsed.data
  if (v.brandColor && v.brandColor.toLowerCase() !== (org.brandColor ?? "").toLowerCase() && !(await hasFeature(org.id, "custom_logo"))) {
    return fail("La couleur personnalisée est incluse dans les formules Pro et Équipe.")
  }

  const supabase = await createClient()
  const { error } = await supabase
    .from("organizations")
    .update({
      name: v.name,
      country: v.country,
      default_currency: v.defaultCurrency,
      brand_color: v.brandColor || null,
      data_retention_days: v.dataRetentionDays,
    })
    .eq("id", org.id)
  if (error) return fail(translateError(error.message))

  await supabase.rpc("log_activity", { org_id: org.id, action_name: "organization.updated", entity_name: "organizations", target_id: org.id })
  refresh()
  return { ok: true, message: "Réglages enregistrés." }
}

export async function uploadLogoAction(formData: FormData): Promise<ActionResult> {
  const { org, role } = await requireOrg()
  if (role !== "org_admin") return fail("Seul un administrateur peut changer le logo.")
  if (!(await hasFeature(org.id, "custom_logo"))) return fail("Le logo personnalisé est inclus dans les formules Pro et Équipe.")
  const writable = await checkWritable(org.id)
  if (!writable.ok) return fail(writable.message)

  const file = formData.get("logo")
  if (!(file instanceof File) || file.size === 0) return fail("Choisissez une image.")
  const ext = LOGO_TYPES[file.type]
  if (!ext) return fail("Format non accepté : utilisez une image PNG, JPEG ou WebP.")
  if (file.size > 2 * 1024 * 1024) return fail("L'image dépasse 2 Mo.")

  const supabase = await createClient()
  const path = `${org.id}/logo-${Date.now()}.${ext}`
  const { error } = await supabase.storage.from("branding").upload(path, file, {
    contentType: file.type,
    cacheControl: "31536000",
    upsert: false,
  })
  if (error) return fail(translateError(error.message))

  const { data: pub } = supabase.storage.from("branding").getPublicUrl(path)
  const previous = org.logoUrl
  const { error: updateError } = await supabase.from("organizations").update({ logo_url: pub.publicUrl }).eq("id", org.id)
  if (updateError) return fail(translateError(updateError.message))

  // Supprime l'ancien logo de l'organisation.
  const marker = `/branding/${org.id}/`
  if (previous?.includes(marker)) {
    await supabase.storage.from("branding").remove([`${org.id}/${previous.split(marker)[1]}`])
  }
  refresh()
  return { ok: true, message: "Logo mis à jour." }
}

export async function removeLogoAction(): Promise<ActionResult> {
  const { org, role } = await requireOrg()
  if (role !== "org_admin") return fail("Seul un administrateur peut retirer le logo.")
  const supabase = await createClient()
  const marker = `/branding/${org.id}/`
  if (org.logoUrl?.includes(marker)) {
    await supabase.storage.from("branding").remove([`${org.id}/${org.logoUrl.split(marker)[1]}`])
  }
  const { error } = await supabase.from("organizations").update({ logo_url: null }).eq("id", org.id)
  if (error) return fail(translateError(error.message))
  refresh()
  return { ok: true, message: "Logo retiré." }
}

export async function inviteMemberAction(input: unknown): Promise<ActionResult<{ link: string }>> {
  const parsed = invitationSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  const { org, role } = await requireOrg()
  if (role !== "org_admin") return fail("Seul un administrateur peut inviter des membres.")

  const supabase = await createClient()
  const { count: pending } = await supabase
    .from("invitations")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", org.id)
    .is("accepted_at", null)
    .gt("expires_at", new Date().toISOString())
  const limit = await checkLimit(org.id, "users", 1 + (pending ?? 0))
  if (!limit.ok) return fail(limit.message)

  const { data: members } = await supabase.rpc("organization_members", { org_id: org.id })
  if (members?.some((m) => m.email?.toLowerCase() === parsed.data.email)) {
    return fail("Cette personne est déjà membre de l'organisation.", { email: "Déjà membre." })
  }

  const { data, error } = await supabase
    .from("invitations")
    .insert({ organization_id: org.id, email: parsed.data.email, role: parsed.data.role })
    .select("token")
    .single()
  if (error) return fail(translateError(error.message))

  await supabase.rpc("log_activity", {
    org_id: org.id,
    action_name: "member.invited",
    entity_name: "invitations",
    extra: { role: parsed.data.role },
  })
  refresh()
  return { ok: true, data: { link: `${siteUrl()}/invitation/${data.token}` }, message: "Invitation créée." }
}

export async function revokeInvitationAction(id: string): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return fail("Invitation introuvable.")
  const { org, role } = await requireOrg()
  if (role !== "org_admin") return fail("Seul un administrateur peut annuler une invitation.")
  const supabase = await createClient()
  const { error } = await supabase.from("invitations").delete().eq("id", id).eq("organization_id", org.id)
  if (error) return fail(translateError(error.message))
  refresh()
  return { ok: true, message: "Invitation annulée." }
}

export async function changeMemberRoleAction(userId: string, newRole: string): Promise<ActionResult> {
  if (!uuid.safeParse(userId).success || !roleSchema.safeParse(newRole).success) return fail("Requête invalide.")
  const { org, role } = await requireOrg()
  if (role !== "org_admin") return fail("Seul un administrateur peut changer les rôles.")
  const supabase = await createClient()
  const { error } = await supabase
    .from("memberships")
    .update({ role: newRole })
    .eq("organization_id", org.id)
    .eq("user_id", userId)
  if (error) return fail(translateError(error.message))
  await supabase.rpc("log_activity", {
    org_id: org.id,
    action_name: "member.role_changed",
    entity_name: "memberships",
    target_id: userId,
    extra: { role: newRole },
  })
  refresh()
  return { ok: true, message: "Rôle modifié." }
}

export async function removeMemberAction(userId: string): Promise<ActionResult> {
  if (!uuid.safeParse(userId).success) return fail("Membre introuvable.")
  const { org, role, user } = await requireOrg()
  if (role !== "org_admin" && userId !== user.id) return fail("Seul un administrateur peut retirer un membre.")
  const supabase = await createClient()
  const { error } = await supabase.from("memberships").delete().eq("organization_id", org.id).eq("user_id", userId)
  if (error) return fail(translateError(error.message))
  await supabase.rpc("log_activity", {
    org_id: org.id,
    action_name: userId === user.id ? "member.left" : "member.removed",
    entity_name: "memberships",
    target_id: userId,
  })
  if (userId === user.id) {
    ;(await cookies()).delete(ORG_COOKIE)
    redirect("/projets")
  }
  refresh()
  return { ok: true, message: "Membre retiré de l'organisation." }
}

export async function updateProfileAction(input: unknown): Promise<ActionResult> {
  const parsed = profileSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  const { user } = await requireOrg()
  const supabase = await createClient()
  const { error } = await supabase
    .from("profiles")
    .update({ full_name: parsed.data.fullName, phone: parsed.data.phone || null })
    .eq("id", user.id)
  if (error) return fail(translateError(error.message))
  revalidatePath("/", "layout")
  return { ok: true, message: "Profil enregistré." }
}

const deleteOrganizationSchema = z.object({ confirmName: z.string().trim().min(1, "Saisissez le nom exact de l'organisation.") })

/**
 * Suppression complète de l'organisation courante par son administrateur :
 * fichiers (données, rapports, logos, factures) puis l'organisation elle-même
 * (projets, jeux de données, membres… supprimés en cascade).
 */
export async function deleteOrganizationAction(input: unknown): Promise<ActionResult> {
  const parsed = deleteOrganizationSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  const { org, role, user } = await requireOrg()
  if (role !== "org_admin") return fail("Seul un administrateur peut supprimer l'organisation.")

  // Vérification du rôle avec le client de l'utilisateur (RLS) avant tout usage du service_role.
  const supabase = await createClient()
  const { data: membership } = await supabase
    .from("memberships")
    .select("role, organizations ( name )")
    .eq("organization_id", org.id)
    .eq("user_id", user.id)
    .maybeSingle()
  const current = membership?.organizations as unknown as { name: string } | null
  if (membership?.role !== "org_admin" || !current) return fail("Seul un administrateur peut supprimer l'organisation.")
  if (current.name.trim() !== parsed.data.confirmName.trim()) {
    return fail("Le nom saisi ne correspond pas : suppression annulée.", {
      confirmName: "Saisissez exactement le nom de l'organisation.",
    })
  }

  const admin = createAdminClient()
  let files = 0
  try {
    files = await removeOrganizationStorage(org.id)
  } catch (e) {
    return fail(e instanceof Error ? e.message : translateError(null))
  }
  const { error } = await admin.from("organizations").delete().eq("id", org.id)
  if (error) return fail(translateError(error.message))

  // L'organisation n'existe plus : entrée de journal conservée sans lien (identifiant dans les détails).
  await admin.from("activity_log").insert({
    organization_id: null,
    user_id: user.id,
    action: "organization.deleted",
    entity: "organizations",
    entity_id: org.id,
    details: { nom: current.name, fichiers: files, par: "org_admin" },
  })

  ;(await cookies()).delete(ORG_COOKIE)
  revalidatePath("/", "layout")
  redirect("/projets")
}

const brandKitSchema = z.object({
  palette: z.array(z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Couleur invalide.")).max(8, "8 couleurs au maximum."),
  footer: z.string().trim().max(200, "200 caractères au maximum."),
})

export async function updateBrandKitAction(input: unknown): Promise<ActionResult> {
  const parsed = brandKitSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Charte invalide.")
  const { org, role } = await requireOrg()
  if (role !== "org_admin") return fail("Seul un administrateur peut modifier ces réglages.")
  const writable = await checkWritable(org.id)
  if (!writable.ok) return fail(writable.message)
  if (!(await hasFeature(org.id, "custom_logo"))) return fail("La charte personnalisée est incluse dans les formules Pro et Équipe.")
  const supabase = await createClient()
  const { error } = await supabase.from("organizations").update({ brand_palette: parsed.data.palette, brand_footer: parsed.data.footer || null }).eq("id", org.id)
  if (error) return fail(translateError(error.message))
  await supabase.rpc("log_activity", { org_id: org.id, action_name: "organization.updated", entity_name: "organizations", target_id: org.id })
  refresh()
  return { ok: true, message: "Charte enregistrée." }
}
