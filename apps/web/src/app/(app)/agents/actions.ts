"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { type ActionResult, fail, translateError } from "@/lib/action-result"
import { AGENT_TEMPLATES } from "@/lib/agent-templates"
import { requireOrg } from "@/lib/auth"
import { UUID_RE, errorText } from "@/lib/indicators"
import { checkWritable } from "@/lib/limits"
import { createClient } from "@/lib/supabase/server"

const lines = (max: number, what: string) =>
  z
    .string()
    .max(4000)
    .transform((t) => t.split("\n").map((l) => l.trim()).filter(Boolean))
    .pipe(z.array(z.string().max(300, "300 caractères au maximum par ligne.")).max(max, `${max} ${what} au maximum.`))

const agentSchema = z.object({
  id: z.string().regex(UUID_RE).nullable(),
  name: z.string().trim().min(1, "Donnez un nom à l'agent.").max(100),
  description: z.string().trim().max(500),
  instructions: z.string().trim().min(1, "Écrivez les consignes de l'agent.").max(4000),
  business_context: z.string().trim().max(8000, "8 000 caractères au maximum pour le contexte de l'agent.").transform((t) => t || null),
  depth: z.enum(["concise", "equilibree", "detaillee"]),
  focus: z.enum(["equilibre", "graphiques", "chiffres", "conseils"]),
  checks: lines(10, "vérifications"),
  starters: lines(8, "questions"),
})

const contextSchema = z.object({
  id: z.string().regex(UUID_RE).nullable(),
  project_id: z.string().regex(UUID_RE).nullable(),
  agent_id: z.string().regex(UUID_RE).nullable(),
  kind: z.enum(["definition", "regle", "document"]),
  title: z.string().trim().min(1, "Donnez un titre.").max(200),
  body: z.string().trim().min(1, "Écrivez le contenu.").max(20_000, "20 000 caractères au maximum."),
})

async function context() {
  const ctx = await requireOrg()
  if (ctx.role === "viewer") throw new Error("Action réservée aux analystes et administrateurs.")
  const writable = await checkWritable(ctx.org.id)
  if (!writable.ok) throw new Error(writable.message)
  return { ...ctx, supabase: await createClient() }
}

export async function saveAgentAction(input: unknown): Promise<ActionResult> {
  const parsed = agentSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Agent incomplet.")
  const { id, ...values } = parsed.data
  try {
    const { org, supabase } = await context()
    const { data, error } = id
      ? await supabase.from("agents").update(values).eq("id", id).eq("organization_id", org.id).select("id")
      : await supabase.from("agents").insert({ ...values, organization_id: org.id }).select("id")
    if (error) return fail(translateError(error.message))
    if (!data.length) return fail("Agent introuvable.")
    revalidatePath("/agents")
    return { ok: true, message: "Agent enregistré." }
  } catch (e) {
    return fail(errorText(e))
  }
}

/** Copie un modèle fourni ou un agent existant ; la copie se modifie ensuite librement. */
export async function copyAgentAction(from: { template: string } | { agent: string }): Promise<ActionResult> {
  try {
    const { org, supabase } = await context()
    let values
    if ("template" in from) {
      const found = AGENT_TEMPLATES.find((t) => t.id === from.template)
      if (!found) return fail("Modèle introuvable.")
      const { id: _, ...rest } = found
      values = { ...rest, business_context: rest.business_context || null }
    } else {
      if (!UUID_RE.test(from.agent)) return fail("Agent introuvable.")
      const { data } = await supabase.from("agents").select("name, description, instructions, business_context, depth, focus, checks, starters").eq("id", from.agent).eq("organization_id", org.id).maybeSingle()
      if (!data) return fail("Agent introuvable.")
      values = { ...data, name: `${data.name.slice(0, 92)} (copie)` }
    }
    const { error } = await supabase.from("agents").insert({ ...values, organization_id: org.id })
    if (error) return fail(translateError(error.message))
    revalidatePath("/agents")
    return { ok: true, message: `Agent « ${values.name} » ajouté.` }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function saveContextAction(input: unknown): Promise<ActionResult> {
  const parsed = contextSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Contenu incomplet.")
  const { id, ...values } = parsed.data
  try {
    const { org, supabase } = await context()
    const { data, error } = id
      ? await supabase.from("context_entries").update(values).eq("id", id).eq("organization_id", org.id).select("id")
      : await supabase.from("context_entries").insert({ ...values, organization_id: org.id }).select("id")
    if (error) return fail(translateError(error.message))
    if (!data.length) return fail("Élément introuvable.")
    revalidatePath("/agents")
    return { ok: true, message: "Contexte enregistré." }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function deleteKnowledgeAction(kind: "agents" | "context_entries", id: string): Promise<ActionResult> {
  if (!UUID_RE.test(id) || !["agents", "context_entries"].includes(kind)) return fail("Élément introuvable.")
  try {
    const { org, supabase } = await context()
    const { error } = await supabase.from(kind).delete().eq("id", id).eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    revalidatePath("/agents")
    return { ok: true, message: "Supprimé." }
  } catch (e) {
    return fail(errorText(e))
  }
}
