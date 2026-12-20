"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import { type ActionResult, fail, fromZodError, translateError } from "@/lib/action-result"
import { requireOrg } from "@/lib/auth"
import { checkWritable } from "@/lib/limits"
import { createClient } from "@/lib/supabase/server"
import { projectSchema } from "@/lib/validation"

const idSchema = z.string().uuid("Identifiant invalide.")

export async function createProjectAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = projectSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  const { org, role } = await requireOrg()
  if (role === "viewer") return fail("Les lecteurs ne peuvent pas créer de projet.")

  const writable = await checkWritable(org.id)
  if (!writable.ok) return fail(writable.message)

  const supabase = await createClient()
  const { data, error } = await supabase
    .from("projects")
    .insert({
      organization_id: org.id,
      name: parsed.data.name,
      description: parsed.data.description || null,
      domain: parsed.data.domain,
    })
    .select("id")
    .single()
  if (error) return fail(translateError(error.message))

  await supabase.rpc("log_activity", {
    org_id: org.id,
    action_name: "project.created",
    entity_name: "projects",
    target_id: data.id,
    extra: { name: parsed.data.name },
  })
  revalidatePath("/projets")
  redirect(`/projets/${data.id}`)
}

export async function updateProjectAction(id: string, input: unknown): Promise<ActionResult> {
  if (!idSchema.safeParse(id).success) return fail("Projet introuvable.")
  const parsed = projectSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  const { org, role } = await requireOrg()
  if (role === "viewer") return fail("Les lecteurs ne peuvent pas modifier un projet.")
  const writable = await checkWritable(org.id)
  if (!writable.ok) return fail(writable.message)

  const supabase = await createClient()
  const { error, count } = await supabase
    .from("projects")
    .update(
      { name: parsed.data.name, description: parsed.data.description || null, domain: parsed.data.domain },
      { count: "exact" }
    )
    .eq("id", id)
    .eq("organization_id", org.id)
  if (error) return fail(translateError(error.message))
  if (!count) return fail("Projet introuvable ou droits insuffisants.")

  await supabase.rpc("log_activity", {
    org_id: org.id,
    action_name: "project.updated",
    entity_name: "projects",
    target_id: id,
  })
  revalidatePath("/projets")
  revalidatePath(`/projets/${id}`)
  return { ok: true, message: "Projet enregistré." }
}

export async function setProjectArchivedAction(id: string, archived: boolean): Promise<ActionResult> {
  if (!idSchema.safeParse(id).success) return fail("Projet introuvable.")
  const { org, role } = await requireOrg()
  if (role === "viewer") return fail("Les lecteurs ne peuvent pas archiver un projet.")
  const writable = await checkWritable(org.id)
  if (!writable.ok) return fail(writable.message)

  const supabase = await createClient()
  const { error, count } = await supabase
    .from("projects")
    .update({ archived }, { count: "exact" })
    .eq("id", id)
    .eq("organization_id", org.id)
  if (error) return fail(translateError(error.message))
  if (!count) return fail("Projet introuvable ou droits insuffisants.")

  await supabase.rpc("log_activity", {
    org_id: org.id,
    action_name: archived ? "project.archived" : "project.restored",
    entity_name: "projects",
    target_id: id,
  })
  revalidatePath("/projets")
  revalidatePath(`/projets/${id}`)
  return { ok: true, message: archived ? "Projet archivé." : "Projet restauré." }
}

type ServerClient = Awaited<ReturnType<typeof createClient>>

/** Supprime récursivement un dossier Storage (profondeur limitée, best effort). */
async function removeFolder(supabase: ServerClient, bucket: string, prefix: string, depth = 0): Promise<void> {
  if (depth > 4) return
  const { data: entries } = await supabase.storage.from(bucket).list(prefix, { limit: 1000 })
  if (!entries?.length) return
  const files = entries.filter((e) => e.id !== null).map((e) => `${prefix}/${e.name}`)
  const folders = entries.filter((e) => e.id === null).map((e) => `${prefix}/${e.name}`)
  if (files.length) await supabase.storage.from(bucket).remove(files)
  await Promise.all(folders.map((f) => removeFolder(supabase, bucket, f, depth + 1)))
}

export async function deleteProjectAction(id: string, confirmName: string): Promise<ActionResult> {
  if (!idSchema.safeParse(id).success) return fail("Projet introuvable.")
  const { org, role } = await requireOrg()
  if (role !== "org_admin") return fail("Seul un administrateur peut supprimer un projet.")

  const supabase = await createClient()
  const { data: project } = await supabase
    .from("projects")
    .select("name")
    .eq("id", id)
    .eq("organization_id", org.id)
    .maybeSingle()
  if (!project) return fail("Projet introuvable.")
  if (project.name.trim() !== confirmName.trim()) {
    return fail("Le nom saisi ne correspond pas au nom du projet.", { confirm: "Saisissez exactement le nom du projet." })
  }

  // Fichiers du projet dans le stockage : jeux de données ({org}/{jeu}/...) et rapports ({org}/{rapport}/...).
  const [{ data: datasets }, { data: reports }] = await Promise.all([
    supabase.from("datasets").select("id").eq("project_id", id).eq("organization_id", org.id),
    supabase.from("reports").select("id").eq("project_id", id).eq("organization_id", org.id),
  ])
  await Promise.all([
    ...(datasets ?? []).map((d) => removeFolder(supabase, "datasets", `${org.id}/${d.id}`)),
    ...(reports ?? []).map((r) => removeFolder(supabase, "reports", `${org.id}/${r.id}`)),
  ])

  const { error } = await supabase.from("projects").delete().eq("id", id).eq("organization_id", org.id)
  if (error) return fail(translateError(error.message))

  await supabase.rpc("log_activity", {
    org_id: org.id,
    action_name: "project.deleted",
    entity_name: "projects",
    target_id: id,
    extra: { name: project.name },
  })
  revalidatePath("/projets")
  redirect("/projets?supprime=1")
}
