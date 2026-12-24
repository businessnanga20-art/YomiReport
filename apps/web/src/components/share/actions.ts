"use server"

import { z } from "zod"

import { type ActionResult, fail, translateError } from "@/lib/action-result"
import { UUID_RE, editorContext, errorText } from "@/lib/indicators"
import { hashPassword } from "@/lib/share"
import { LINK_COLUMNS, toLinkView } from "@/lib/share-links"
import { createClient } from "@/lib/supabase/server"
import type { ShareLinkView } from "./types"

const targetSchema = z.object({ type: z.enum(["dashboard", "story"]), id: z.string().regex(UUID_RE) })
const inputSchema = z.object({
  expiresAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date d'expiration invalide.")
    .nullish(),
  password: z.string().max(200, "200 caractères au maximum.").nullish(),
  embed: z.boolean().default(false),
  sites: z.string().max(2000).default(""),
  theme: z.enum(["clair", "sombre"]).default("clair"),
})

/** Élément partageable : projet lisible (RLS) et droits d'édition vérifiés. */
async function shareContext(input: unknown) {
  const target = targetSchema.parse(input)
  const supabase = await createClient()
  const { data } =
    target.type === "dashboard"
      ? await supabase.from("dashboards").select("project_id").eq("id", target.id).maybeSingle()
      : await supabase.from("stories").select("project_id").eq("id", target.id).maybeSingle()
  if (!data) throw new Error("Élément introuvable.")
  return { target, ...(await editorContext(data.project_id)) }
}

/** « exemple.com » ou « https://exemple.com/page » → « https://exemple.com ». */
function parseSites(text: string): string[] | null {
  const out = new Set<string>()
  for (const raw of text.split(/[\s,;]+/).filter(Boolean)) {
    let url: URL
    try {
      url = new URL(raw.includes("://") ? raw : `https://${raw}`)
    } catch {
      return null
    }
    const local = url.hostname === "localhost"
    if (!(url.protocol === "https:" || (local && url.protocol === "http:")) || !(local || /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(url.hostname))) return null
    out.add(url.origin)
  }
  return [...out].slice(0, 20)
}

export async function createShareAction(targetInput: unknown, input: unknown): Promise<ActionResult<ShareLinkView>> {
  const parsed = inputSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Paramètres invalides.")
  const { expiresAt, password, embed, sites, theme } = parsed.data
  if (password && password.length < 6) return fail("Le mot de passe doit contenir au moins 6 caractères.", { password: "6 caractères au minimum." })
  const origins = embed ? parseSites(sites) : []
  if (!origins) return fail("Un site est mal écrit. Exemple : https://www.mon-site.com", { sites: "Un site par ligne." })
  if (embed && !origins.length) return fail("Indiquez au moins un site autorisé à afficher ce contenu.", { sites: "Un site par ligne." })
  try {
    const { target, supabase, org } = await shareContext(targetInput)
    let expires: string | null = null
    if (expiresAt) {
      const d = new Date(`${expiresAt}T23:59:59+01:00`)
      if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now()) return fail("La date d'expiration doit être dans le futur.", { expiresAt: "Choisissez une date future." })
      expires = d.toISOString()
    }
    const { data, error } = await supabase
      .from("share_links")
      .insert({
        organization_id: org.id,
        target_type: target.type,
        target_id: target.id,
        expires_at: expires,
        password_hash: password && !embed ? await hashPassword(password) : null,
        embed,
        embed_sites: origins,
        embed_theme: theme,
      })
      .select(LINK_COLUMNS)
      .single()
    if (error) return fail(translateError(error.message))
    await supabase.rpc("log_activity", { org_id: org.id, action_name: "share.created", entity_name: "share_links", target_id: target.id, extra: { embed } })
    return { ok: true, message: embed ? "Code d'intégration créé." : "Lien de partage créé.", data: toLinkView(data) }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function revokeShareAction(targetInput: unknown, linkId: string): Promise<ActionResult> {
  if (!UUID_RE.test(linkId)) return fail("Lien introuvable.")
  try {
    const { target, supabase, org } = await shareContext(targetInput)
    const { error } = await supabase
      .from("share_links")
      .update({ revoked: true })
      .eq("id", linkId)
      .eq("target_type", target.type)
      .eq("target_id", target.id)
      .eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    await supabase.rpc("log_activity", { org_id: org.id, action_name: "share.revoked", entity_name: "share_links", target_id: target.id })
    return { ok: true, message: "Lien désactivé : il ne donne plus accès au contenu." }
  } catch (e) {
    return fail(errorText(e))
  }
}
