"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { type ActionResult, fail, translateError } from "@/lib/action-result"
import type { ConnectionConfig, SourceTable } from "@/lib/connections"
import { engineFetch } from "@/lib/engine"
import { UUID_RE, editorContext, errorText } from "@/lib/indicators"
import { enqueueJob } from "@/lib/jobs"
import { checkLimit, getPlanState, incrementUsage } from "@/lib/limits"
import { createAdminClient } from "@/lib/supabase/admin"

/** Connexion de l'organisation avec son secret chiffré (droits déjà vérifiés par l'appelant). */
async function connection(orgId: string, id: string) {
  const { data } = await createAdminClient().from("connections").select("id, kind, name, config, secret_encrypted").eq("id", id).eq("organization_id", orgId).maybeSingle()
  if (!data) throw new Error("Connexion introuvable.")
  const { preset: _, ...config } = (data.config ?? {}) as ConnectionConfig
  return { ...data, config }
}

export async function listTablesAction(projectId: string, connectionId: string): Promise<ActionResult<SourceTable[]>> {
  if (!UUID_RE.test(connectionId)) return fail("Connexion introuvable.")
  try {
    const { org } = await editorContext(projectId)
    const c = await connection(org.id, connectionId)
    const { tables } = await engineFetch<{ tables: SourceTable[] }>(
      "/sources/tables",
      { organization_id: org.id, kind: c.kind, config: c.config, secret_encrypted: c.secret_encrypted },
      { timeoutMs: 110_000 }
    )
    return { ok: true, data: tables }
  } catch (e) {
    return fail(errorText(e))
  }
}

export type PublicCatalog = { indicators: { code: string; theme: string; label: string }[]; countries: { code: string; name: string }[] }

export async function publicCatalogAction(projectId: string): Promise<ActionResult<PublicCatalog>> {
  try {
    await editorContext(projectId)
    return { ok: true, data: await engineFetch<PublicCatalog>("/sources/public", {}, { timeoutMs: 90_000 }) }
  } catch (e) {
    return fail(errorText(e))
  }
}

const importSchema = z.object({
  name: z.string().trim().min(1, "Donnez un nom au jeu de données.").max(200, "200 caractères au maximum."),
  auto: z.boolean(),
  source: z.union([
    z.object({ connection_id: z.string().regex(UUID_RE), schema: z.string().max(400), table: z.string().min(1, "Choisissez un élément à importer.").max(400) }),
    z.object({
      indicators: z.array(z.string().regex(/^[A-Z0-9.]+$/)).min(1, "Choisissez au moins un indicateur.").max(10, "10 indicateurs au maximum."),
      countries: z.array(z.string().regex(/^[A-Z]{3}$/)).min(1, "Choisissez au moins un pays.").max(60, "60 pays au maximum."),
      start: z.number().int().min(1960).max(2100),
      end: z.number().int().min(1960).max(2100),
    }),
  ]),
})

export async function importSourceAction(projectId: string, input: unknown): Promise<ActionResult> {
  const parsed = importSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues.at(-1)?.message ?? "Choix incomplet.")
  const { name, auto, source } = parsed.data
  if ("start" in source && source.start > source.end) return fail("L'année de début doit précéder l'année de fin.")
  try {
    const { org, user, supabase } = await editorContext(projectId)
    const limit = await checkLimit(org.id, "files", 1)
    if (!limit.ok) return fail(limit.message)
    const fromConnection = "connection_id" in source ? source : null
    const c = fromConnection && (await connection(org.id, fromConnection.connection_id))
    const { data: dataset, error } = await supabase
      .from("datasets")
      .insert({
        organization_id: org.id,
        project_id: projectId,
        name,
        source: c ? "connection" : "public",
        connection_id: c?.id ?? null,
        source_config: fromConnection ? { schema: fromConnection.schema, table: fromConnection.table } : source,
        source_file_name: c?.name ?? "Banque mondiale",
        sheet_auto: auto,
        status: "import_en_cours",
      })
      .select("id")
      .single()
    if (error) return fail(translateError(error.message))
    const plan = await getPlanState(org.id)
    await enqueueJob(org.id, "source_sync", { dataset_id: dataset.id, max_rows: plan.limits.max_rows_per_file ?? null }, user.id)
    await incrementUsage(org.id, { files_imported: 1 })
    await supabase.rpc("log_activity", { org_id: org.id, action_name: "dataset.source_imported", entity_name: "datasets", target_id: dataset.id, extra: { source: c?.kind ?? "public" } })
    revalidatePath(`/projets/${projectId}`)
    return { ok: true, message: "Import lancé." }
  } catch (e) {
    return fail(errorText(e))
  }
}
