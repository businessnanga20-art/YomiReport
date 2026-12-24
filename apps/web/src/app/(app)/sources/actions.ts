"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { type ActionResult, fail, translateError } from "@/lib/action-result"
import { requireOrg } from "@/lib/auth"
import { engineFetch } from "@/lib/engine"
import { UUID_RE, errorText } from "@/lib/indicators"
import { checkWritable } from "@/lib/limits"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

const schema = z
  .object({
    kind: z.enum(["postgresql", "mysql", "sqlserver", "airtable", "hubspot", "slack"]),
    name: z.string().trim().min(1, "Donnez un nom à la connexion.").max(120, "120 caractères au maximum."),
    host: z.string().trim().max(253).default(""),
    port: z.coerce.number().int().min(1, "Port invalide.").max(65535, "Port invalide.").nullish(),
    database: z.string().trim().max(128).default(""),
    user: z.string().trim().max(128).default(""),
    allow_self_signed: z.boolean().default(false),
    secret: z.string().min(1, "Renseignez le mot de passe ou le jeton.").max(2000),
  })
  .superRefine((v, ctx) => {
    if (!["postgresql", "mysql", "sqlserver"].includes(v.kind)) return
    if (!v.host || !v.database || !v.user) ctx.addIssue({ code: "custom", message: "Renseignez l'hôte, la base et l'utilisateur." })
  })

async function workerContext() {
  const ctx = await requireOrg()
  if (ctx.role === "viewer") throw new Error("Action réservée aux analystes et administrateurs.")
  const writable = await checkWritable(ctx.org.id)
  if (!writable.ok) throw new Error(writable.message)
  return ctx
}

export async function createConnectionAction(input: unknown): Promise<ActionResult> {
  const parsed = schema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Paramètres invalides.")
  const { kind, name, secret, ...rest } = parsed.data
  try {
    const { org, user } = await workerContext()
    const database = ["postgresql", "mysql", "sqlserver"].includes(kind)
    const config = database ? { ...rest, port: rest.port ?? null } : {}
    const res = await engineFetch<{ secret_encrypted: string; tables: unknown[] }>("/sources/connect", { organization_id: org.id, kind, config, secret }, { timeoutMs: 110_000 })
    // Écriture technique : le secret chiffré n'est jamais lisible par un utilisateur.
    const { data, error } = await createAdminClient()
      .from("connections")
      .insert({ organization_id: org.id, kind, name, config, secret_encrypted: res.secret_encrypted, created_by: user.id })
      .select("id")
      .single()
    if (error) return fail(translateError(error.message))
    const supabase = await createClient()
    await supabase.rpc("log_activity", { org_id: org.id, action_name: "connection.created", entity_name: "connections", target_id: data.id, extra: { kind } })
    revalidatePath("/sources")
    return { ok: true, message: kind === "slack" ? "Slack est connecté : un message de test a été envoyé." : `Connexion réussie : ${res.tables.length} table(s) disponible(s).` }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function deleteConnectionAction(id: string): Promise<ActionResult> {
  if (!UUID_RE.test(id)) return fail("Connexion introuvable.")
  try {
    const { org } = await workerContext()
    const { error } = await createAdminClient().from("connections").delete().eq("id", id).eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    const supabase = await createClient()
    await supabase.rpc("log_activity", { org_id: org.id, action_name: "connection.deleted", entity_name: "connections", target_id: id })
    revalidatePath("/sources")
    return { ok: true, message: "Connexion supprimée. Les données déjà importées sont conservées." }
  } catch (e) {
    return fail(errorText(e))
  }
}
