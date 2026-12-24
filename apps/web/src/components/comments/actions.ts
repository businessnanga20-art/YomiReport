"use server"

import { z } from "zod"

import { type ActionResult, fail, translateError } from "@/lib/action-result"
import { UUID_RE, errorText, readerContext } from "@/lib/indicators"
import { canEdit } from "@/lib/roles"
import { type Person, projectPeople, sendNotifications } from "@/lib/project-people"

const targetSchema = z.object({ type: z.enum(["project", "dashboard", "report", "story"]), id: z.string().regex(UUID_RE) })
export type CommentTarget = z.infer<typeof targetSchema>
export type CommentView = { id: string; parentId: string | null; author: string; mine: boolean; body: string; createdAt: string; resolved: boolean }
export type CommentsData = { comments: CommentView[]; people: Person[]; canModerate: boolean; isAdmin: boolean }

function pageOf(projectId: string, t: CommentTarget) {
  const path = { project: "tableaux-de-bord", dashboard: `tableaux-de-bord/${t.id}`, report: "rapports", story: `recits/${t.id}` }[t.type]
  return `/projets/${projectId}/${path}?commentaires=${t.id}`
}

export async function loadCommentsAction(projectId: string, target: CommentTarget): Promise<ActionResult<CommentsData>> {
  const t = targetSchema.safeParse(target)
  if (!t.success) return fail("Élément introuvable.")
  try {
    const { org, user, role, supabase } = await readerContext(projectId)
    const [{ data, error }, people] = await Promise.all([
      supabase
        .from("comments")
        .select("id, parent_id, author_id, body, resolved_at, created_at, profiles ( full_name )")
        .eq("project_id", projectId)
        .eq("target_type", t.data.type)
        .eq("target_id", t.data.id)
        .order("created_at")
        .limit(500),
      projectPeople(org.id, projectId),
    ])
    if (error) return fail(translateError(error.message))
    const names = new Map(people.map((p) => [p.id, p.name]))
    return {
      ok: true,
      data: {
        people: people.filter((p) => p.id !== user.id),
        canModerate: canEdit(role),
        isAdmin: role === "org_admin",
        comments: data.map((c) => ({
          id: c.id,
          parentId: c.parent_id,
          author: names.get(c.author_id ?? "") ?? c.profiles?.full_name ?? "Ancien membre",
          mine: c.author_id === user.id,
          body: c.body,
          createdAt: c.created_at,
          resolved: Boolean(c.resolved_at),
        })),
      },
    }
  } catch (e) {
    return fail(errorText(e))
  }
}

const postSchema = z.object({
  target: targetSchema,
  parentId: z.string().regex(UUID_RE).nullable(),
  body: z.string().trim().min(1, "Écrivez un commentaire.").max(4000, "4 000 caractères au maximum."),
  mentions: z.array(z.string().regex(UUID_RE)).max(20, "20 personnes au maximum."),
})

export async function postCommentAction(projectId: string, input: unknown): Promise<ActionResult> {
  const parsed = postSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Commentaire invalide.")
  const { target, parentId, body } = parsed.data
  try {
    const { org, user, supabase } = await readerContext(projectId)
    const people = new Set((await projectPeople(org.id, projectId)).map((p) => p.id))
    const mentions = [...new Set(parsed.data.mentions)].filter((id) => people.has(id) && id !== user.id)
    let thread: string[] = []
    if (parentId) {
      const { data } = await supabase
        .from("comments")
        .select("id, parent_id, author_id")
        .eq("target_type", target.type)
        .eq("target_id", target.id)
        .or(`id.eq.${parentId},parent_id.eq.${parentId}`)
      if (!data?.some((c) => c.id === parentId && !c.parent_id)) return fail("Cette discussion n'existe plus.")
      thread = data.map((c) => c.author_id).filter((id): id is string => Boolean(id) && people.has(id!) && id !== user.id && !mentions.includes(id!))
    }
    const { error } = await supabase
      .from("comments")
      .insert({ organization_id: org.id, project_id: projectId, target_type: target.type, target_id: target.id, parent_id: parentId, body, mentions })
    if (error) return fail(translateError(error.message))
    const who = user.fullName || user.email
    const href = pageOf(projectId, target)
    await sendNotifications(org.id, projectId, mentions, { kind: "mention", title: `${who} vous a mentionné`, body, href })
    await sendNotifications(org.id, projectId, thread, { kind: "reponse", title: `${who} a répondu dans une discussion`, body, href })
    return { ok: true }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function changeCommentAction(projectId: string, id: string, change: "resolve" | "reopen" | "delete"): Promise<ActionResult> {
  if (!UUID_RE.test(id)) return fail("Commentaire introuvable.")
  try {
    const { supabase } = await readerContext(projectId)
    const table = supabase.from("comments")
    const { data, error } =
      change === "delete"
        ? await table.delete().eq("id", id).eq("project_id", projectId).select("id")
        : await table.update({ resolved_at: change === "resolve" ? new Date().toISOString() : null }).eq("id", id).eq("project_id", projectId).select("id")
    if (error) return fail(translateError(error.message))
    return data.length ? { ok: true } : fail("Vous ne pouvez pas modifier ce commentaire.")
  } catch (e) {
    return fail(errorText(e))
  }
}
