import "server-only"

import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

export type Person = { id: string; name: string }

/** Membres qui peuvent ouvrir un projet (tous, ou seulement les personnes ajoutées s'il est privé). */
export async function projectPeople(orgId: string, projectId: string): Promise<Person[]> {
  const supabase = await createClient()
  const admin = createAdminClient()
  const [{ data: members }, { data: project }, { data: added }] = await Promise.all([
    supabase.rpc("organization_members", { org_id: orgId }),
    admin.from("projects").select("visibility, created_by").eq("id", projectId).eq("organization_id", orgId).maybeSingle(),
    admin.from("project_members").select("user_id").eq("project_id", projectId).eq("organization_id", orgId),
  ])
  if (!project) return []
  const allowed = new Set([project.created_by, ...(added ?? []).map((a) => a.user_id)])
  return (members ?? [])
    .filter((m) => m.status !== "suspendu" && (project.visibility === "equipe" || m.role === "org_admin" || allowed.has(m.user_id)))
    .map((m) => ({ id: m.user_id, name: m.full_name || m.email }))
}

/** Écriture technique : les destinataires doivent venir de `projectPeople`. */
export async function sendNotifications(
  orgId: string,
  projectId: string,
  userIds: string[],
  note: { kind: "mention" | "reponse" | "partage"; title: string; body?: string; href: string }
) {
  if (!userIds.length) return
  const { error } = await createAdminClient()
    .from("notifications")
    .insert([...new Set(userIds)].map((user_id) => ({ organization_id: orgId, project_id: projectId, user_id, kind: note.kind, title: note.title.slice(0, 200), body: note.body?.slice(0, 300) ?? null, href: note.href })))
  if (error) console.error("Notification non enregistrée :", error.message)
}
