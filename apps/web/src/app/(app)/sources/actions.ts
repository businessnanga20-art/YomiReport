"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { type ActionResult, fail, translateError } from "@/lib/action-result"
import { requireOrg } from "@/lib/auth"
import { KIND_VALUES, connectorFor, isDatabase } from "@/lib/connections"
import { engineFetch } from "@/lib/engine"
import { UUID_RE, errorText } from "@/lib/indicators"
import { checkWritable } from "@/lib/limits"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

const text = (max: number) => z.string().trim().max(max, "Un des champs est trop long.").default("")

const schema = z
  .object({
    kind: z.enum(KIND_VALUES),
    preset: text(40),
    name: z.string().trim().min(1, "Donnez un nom à la connexion.").max(120, "120 caractères au maximum."),
    host: text(253),
    port: z.coerce.number().int().min(1, "Port invalide.").max(65535, "Port invalide.").nullish(),
    database: text(128),
    user: text(128),
    account: text(253),
    client_id: text(300),
    project: text(100),
    role: text(128),
    site: text(400),
    warehouse: text(200),
    allow_self_signed: z.boolean().default(false),
    secret: z.string().min(1, "Renseignez le mot de passe, la clé ou le jeton.").max(8000, "Cette clé est trop longue."),
  })
  .superRefine((v, ctx) => {
    const missing = connectorFor(v.kind, v.preset)?.fields.find((f) => !f.optional && !v[f.key])
    if (missing) ctx.addIssue({ code: "custom", message: `Renseignez le champ « ${missing.label} ».` })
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
  const { kind, preset, name, secret, ...rest } = parsed.data
  try {
    const { org, user } = await workerContext()
    // Seuls les champs prévus pour ce service sont transmis et enregistrés.
    const connector = connectorFor(kind, preset)
    const config: Record<string, string | number | boolean | null> = Object.fromEntries((connector?.fields ?? []).map((f) => [f.key, rest[f.key] ?? null]).filter(([, v]) => v !== "" && v !== null))
    if (isDatabase(kind)) config.allow_self_signed = rest.allow_self_signed
    const res = await engineFetch<{ secret_encrypted: string; tables: unknown[] }>("/sources/connect", { organization_id: org.id, kind, config, secret }, { timeoutMs: 110_000 })
    // Écriture technique : le secret chiffré n'est jamais lisible par un utilisateur.
    const { data, error } = await createAdminClient()
      .from("connections")
      .insert({ organization_id: org.id, kind, name, config: { ...config, preset: connector?.id ?? kind }, secret_encrypted: res.secret_encrypted, created_by: user.id })
      .select("id")
      .single()
    if (error) return fail(translateError(error.message))
    const supabase = await createClient()
    await supabase.rpc("log_activity", { org_id: org.id, action_name: "connection.created", entity_name: "connections", target_id: data.id, extra: { kind } })
    revalidatePath("/sources")
    return { ok: true, message: kind === "slack" ? "Slack est connecté : un message de test a été envoyé." : `Connexion réussie : ${res.tables.length} élément${res.tables.length > 1 ? "s" : ""} disponible${res.tables.length > 1 ? "s" : ""}.` }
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
