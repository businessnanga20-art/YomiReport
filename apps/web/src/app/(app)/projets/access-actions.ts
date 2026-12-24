"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { type ActionResult, fail, translateError } from "@/lib/action-result"
import { UUID_RE, editorContext, errorText } from "@/lib/indicators"
import { projectPeople, sendNotifications } from "@/lib/project-people"

export type ProjectAccess = { visibility: "equipe" | "prive"; people: { id: string; name: string; member: boolean; always: string | null }[] }

export async function loadProjectAccessAction(projectId: string): Promise<ActionResult<ProjectAccess>> {
  try {
    const { org, user, supabase } = await editorContext(projectId)
    const [{ data: project }, { data: members }, { data: added }] = await Promise.all([
      supabase.from("projects").select("visibility, created_by").eq("id", projectId).single(),
      supabase.rpc("organization_members", { org_id: org.id }),
      supabase.from("project_members").select("user_id").eq("project_id", projectId),
    ])
    if (!project) return fail("Projet introuvable.")
    const ids = new Set((added ?? []).map((a) => a.user_id))
    return {
      ok: true,
      data: {
        visibility: project.visibility as ProjectAccess["visibility"],
        people: (members ?? []).map((m) => ({
          id: m.user_id,
          name: m.full_name || m.email,
          member: ids.has(m.user_id),
          always: m.role === "org_admin" ? "administrateur" : m.user_id === project.created_by ? "créateur" : m.user_id === user.id ? "vous" : null,
        })),
      },
    }
  } catch (e) {
    return fail(errorText(e))
  }
}

const schema = z.object({ visibility: z.enum(["equipe", "prive"]), members: z.array(z.string().regex(UUID_RE)).max(500) })

export async function saveProjectAccessAction(projectId: string, input: unknown): Promise<ActionResult> {
  const parsed = schema.safeParse(input)
  if (!parsed.success) return fail("Choix invalide.")
  const { visibility } = parsed.data
  try {
    const { org, user, project, supabase } = await editorContext(projectId)
    if (visibility === "prive") {
      // La personne qui restreint l'accès s'ajoute d'abord elle-même, pour ne pas perdre le projet.
      const wanted = new Set([user.id, ...parsed.data.members])
      const { data: current } = await supabase.from("project_members").select("user_id").eq("project_id", projectId)
      const before = new Set((current ?? []).map((m) => m.user_id))
      const added = [...wanted].filter((id) => !before.has(id))
      if (added.length) {
        const { error } = await supabase.from("project_members").insert(added.map((user_id) => ({ project_id: projectId, user_id, organization_id: org.id })))
        if (error) return fail(translateError(error.message))
      }
      const { error } = await supabase.from("projects").update({ visibility }).eq("id", projectId).eq("organization_id", org.id)
      if (error) return fail(translateError(error.message))
      const removed = [...before].filter((id) => !wanted.has(id))
      if (removed.length) {
        const { error: e } = await supabase.from("project_members").delete().eq("project_id", projectId).in("user_id", removed)
        if (e) return fail(translateError(e.message))
      }
      const people = new Set((await projectPeople(org.id, projectId)).map((p) => p.id))
      await sendNotifications(org.id, projectId, added.filter((id) => id !== user.id && people.has(id)), {
        kind: "partage",
        title: `${user.fullName || user.email} vous a donné accès au projet « ${project.name} »`,
        href: `/projets/${projectId}/tableaux-de-bord`,
      })
    } else {
      const { error } = await supabase.from("projects").update({ visibility }).eq("id", projectId).eq("organization_id", org.id)
      if (error) return fail(translateError(error.message))
    }
    await supabase.rpc("log_activity", { org_id: org.id, action_name: "project.access_changed", entity_name: "projects", target_id: projectId, extra: { visibility } })
    revalidatePath("/projets", "layout")
    return { ok: true, message: visibility === "prive" ? "Projet privé : seules les personnes choisies y ont accès." : "Projet ouvert à toute l'équipe." }
  } catch (e) {
    return fail(errorText(e))
  }
}
