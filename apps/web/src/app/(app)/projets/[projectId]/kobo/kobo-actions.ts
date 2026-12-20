"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { type ActionResult, fail, translateError } from "@/lib/action-result"
import { requireOrg } from "@/lib/auth"
import { EngineError, engineFetch } from "@/lib/engine"
import { enqueueJob } from "@/lib/jobs"
import { checkLimit, checkWritable, getPlanState, hasFeature, incrementUsage } from "@/lib/limits"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

const uuid = z.string().uuid()

const UPGRADE_MESSAGE =
  "La connexion KoboToolbox n'est pas incluse dans votre formule. Passez à une formule supérieure depuis la page Abonnement."

export type KoboForm = {
  uid: string
  name: string
  submission_count: number
  active: boolean
  date_modified: string | null
  owner: string | null
}

export type KoboConnection = {
  id: string
  server_url: string
  username: string | null
  last_used_at: string | null
}

export type KoboRecipe = { id: string; name: string }

function message(e: unknown): string {
  if (e instanceof EngineError) return e.message
  return e instanceof Error ? e.message : translateError(null)
}

async function requireKoboEditor(projectId: string, { write = true } = {}) {
  if (!uuid.safeParse(projectId).success) throw new Error("Projet introuvable.")
  const ctx = await requireOrg()
  if (ctx.role === "viewer") throw new Error("Action réservée aux analystes et administrateurs.")
  const supabase = await createClient()
  const { data: project } = await supabase
    .from("projects")
    .select("id, archived")
    .eq("id", projectId)
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  if (!project) throw new Error("Projet introuvable.")
  if (write) {
    if (project.archived) throw new Error("Ce projet est archivé : restaurez-le pour importer des données.")
    if (!(await hasFeature(ctx.org.id, "kobo"))) throw new Error(UPGRADE_MESSAGE)
    const writable = await checkWritable(ctx.org.id)
    if (!writable.ok) throw new Error(writable.message)
  }
  return { ...ctx, supabase, project }
}

async function listConnections(supabase: Awaited<ReturnType<typeof createClient>>, orgId: string) {
  const { data } = await supabase
    .from("kobo_connections")
    .select("id, server_url, username, last_used_at")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false })
  return (data ?? []) as KoboConnection[]
}

async function listRecipes(supabase: Awaited<ReturnType<typeof createClient>>, orgId: string, projectId: string) {
  const { data } = await supabase
    .from("recipes")
    .select("id, name")
    .eq("organization_id", orgId)
    .eq("project_id", projectId)
    .order("updated_at", { ascending: false })
  return (data ?? []) as KoboRecipe[]
}

/** Contexte de la fenêtre d'import : formule, connexions et recettes du projet. */
export async function getKoboContextAction(projectId: string): Promise<
  ActionResult<{ enabled: boolean; connections: KoboConnection[]; recipes: KoboRecipe[]; importedUids: string[] }>
> {
  try {
    const { org, supabase } = await requireKoboEditor(projectId, { write: false })
    const enabled = await hasFeature(org.id, "kobo")
    if (!enabled) return { ok: true, data: { enabled, connections: [], recipes: [], importedUids: [] } }
    const [connections, recipes, { data: imported }] = await Promise.all([
      listConnections(supabase, org.id),
      listRecipes(supabase, org.id, projectId),
      supabase
        .from("datasets")
        .select("kobo_asset_uid")
        .eq("organization_id", org.id)
        .eq("project_id", projectId)
        .not("kobo_asset_uid", "is", null)
        .is("kobo_repeat_group", null),
    ])
    return {
      ok: true,
      data: {
        enabled,
        connections,
        recipes,
        importedUids: (imported ?? []).map((d) => d.kobo_asset_uid as string),
      },
    }
  } catch (e) {
    return fail(message(e))
  }
}

const connectSchema = z.object({
  serverUrl: z.string().trim().min(3, "Indiquez l'adresse du serveur.").max(300),
  token: z
    .string()
    .trim()
    .min(10, "Le jeton d'API semble incomplet.")
    .max(200, "Le jeton d'API est trop long.")
    .regex(/^\S+$/, "Le jeton d'API ne doit pas contenir d'espace."),
})

/**
 * Vérifie le jeton auprès de Kobo (via le moteur) et enregistre la connexion.
 * Le jeton est chiffré par le moteur : ce serveur ne conserve que le bloc chiffré.
 */
export async function connectKoboAction(
  projectId: string,
  input: unknown
): Promise<ActionResult<{ connection: KoboConnection; forms: KoboForm[] }>> {
  const parsed = connectSchema.safeParse(input)
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message
    return fail("Certains champs sont à corriger.", fieldErrors)
  }
  try {
    const { org, user, supabase } = await requireKoboEditor(projectId)
    const res = await engineFetch<{ server_url: string; username: string | null; token_encrypted: string; forms: KoboForm[] }>(
      "/kobo/connect",
      { organization_id: org.id, server_url: parsed.data.serverUrl, api_token: parsed.data.token },
      { timeoutMs: 90_000 }
    )
    const admin = createAdminClient()
    const existing = (await listConnections(supabase, org.id)).find(
      (c) => c.server_url === res.server_url && (c.username ?? null) === (res.username ?? null)
    )
    let connectionId: string
    if (existing) {
      const { error } = await admin
        .from("kobo_connections")
        .update({ api_token_encrypted: res.token_encrypted, last_used_at: new Date().toISOString() })
        .eq("id", existing.id)
        .eq("organization_id", org.id)
      if (error) return fail(translateError(error.message))
      connectionId = existing.id
    } else {
      const { data, error } = await admin
        .from("kobo_connections")
        .insert({
          organization_id: org.id,
          server_url: res.server_url,
          api_token_encrypted: res.token_encrypted,
          username: res.username,
          created_by: user.id,
          last_used_at: new Date().toISOString(),
        })
        .select("id")
        .single()
      if (error) return fail(translateError(error.message))
      connectionId = data.id
    }
    await supabase.rpc("log_activity", {
      org_id: org.id,
      action_name: existing ? "kobo.reconnected" : "kobo.connected",
      entity_name: "kobo_connections",
      target_id: connectionId,
      extra: { server: res.server_url },
    })
    return {
      ok: true,
      data: {
        connection: { id: connectionId, server_url: res.server_url, username: res.username, last_used_at: new Date().toISOString() },
        forms: res.forms,
      },
    }
  } catch (e) {
    return fail(message(e))
  }
}

async function getConnectionSecret(orgId: string, connectionId: string) {
  if (!uuid.safeParse(connectionId).success) throw new Error("Connexion introuvable.")
  const admin = createAdminClient()
  const { data } = await admin
    .from("kobo_connections")
    .select("id, server_url, api_token_encrypted")
    .eq("id", connectionId)
    .eq("organization_id", orgId)
    .maybeSingle()
  if (!data) throw new Error("Cette connexion KoboToolbox n'existe plus.")
  return data
}

/** Liste des formulaires d'une connexion enregistrée. */
export async function listKoboFormsAction(projectId: string, connectionId: string): Promise<ActionResult<{ forms: KoboForm[] }>> {
  try {
    const { org } = await requireKoboEditor(projectId)
    const conn = await getConnectionSecret(org.id, connectionId)
    const res = await engineFetch<{ forms: KoboForm[] }>(
      "/kobo/forms",
      { organization_id: org.id, server_url: conn.server_url, token_encrypted: conn.api_token_encrypted },
      { timeoutMs: 90_000 }
    )
    return { ok: true, data: { forms: res.forms } }
  } catch (e) {
    return fail(message(e))
  }
}

const importSchema = z.object({
  connectionId: uuid,
  assetUid: z.string().regex(/^[\w-]{1,100}$/),
  formName: z.string().trim().min(1).max(150),
  recipeId: uuid.nullable().default(null),
})

async function assertRecipe(supabase: Awaited<ReturnType<typeof createClient>>, orgId: string, projectId: string, recipeId: string | null) {
  if (!recipeId) return
  const { data } = await supabase
    .from("recipes")
    .select("id")
    .eq("id", recipeId)
    .eq("organization_id", orgId)
    .eq("project_id", projectId)
    .maybeSingle()
  if (!data) throw new Error("Cette recette n'existe plus.")
}

/** Premier import d'un formulaire : crée le jeu de données principal et lance la synchronisation. */
export async function startKoboImportAction(
  projectId: string,
  input: unknown
): Promise<ActionResult<{ datasetId: string; jobId: string }>> {
  const parsed = importSchema.safeParse(input)
  if (!parsed.success) return fail("Choisissez un formulaire à importer.")
  try {
    const { org, user, supabase } = await requireKoboEditor(projectId)
    const { connectionId, assetUid, formName, recipeId } = parsed.data
    await getConnectionSecret(org.id, connectionId)
    await assertRecipe(supabase, org.id, projectId, recipeId)
    const limit = await checkLimit(org.id, "files", 1)
    if (!limit.ok) return fail(limit.message)

    const { data: existing } = await supabase
      .from("datasets")
      .select("id")
      .eq("organization_id", org.id)
      .eq("project_id", projectId)
      .eq("kobo_asset_uid", assetUid)
      .is("kobo_repeat_group", null)
      .maybeSingle()
    if (existing) return fail("Ce formulaire est déjà importé dans ce projet : utilisez « Mettre à jour » sur son jeu de données.")

    const { data: dataset, error } = await supabase
      .from("datasets")
      .insert({
        organization_id: org.id,
        project_id: projectId,
        name: formName,
        source: "kobo",
        source_file_name: formName,
        kobo_connection_id: connectionId,
        kobo_asset_uid: assetUid,
        kobo_recipe_id: recipeId,
        status: "import_en_cours",
      })
      .select("id")
      .single()
    if (error) return fail(translateError(error.message))

    const plan = await getPlanState(org.id)
    const jobId = await enqueueJob(
      org.id,
      "kobo_sync",
      { dataset_id: dataset.id, max_rows: plan.limits.max_rows_per_file ?? null },
      user.id
    )
    await incrementUsage(org.id, { files_imported: 1 })
    await supabase.rpc("log_activity", {
      org_id: org.id,
      action_name: "dataset.kobo_imported",
      entity_name: "datasets",
      target_id: dataset.id,
      extra: { form: assetUid, recipe: recipeId },
    })
    revalidatePath(`/projets/${projectId}`)
    return { ok: true, data: { datasetId: dataset.id, jobId } }
  } catch (e) {
    return fail(message(e))
  }
}

export type KoboSyncInfo = {
  mainId: string
  formName: string
  connected: boolean
  server: string | null
  syncedAt: string | null
  tables: { id: string; name: string; repeatGroup: string | null; recipeId: string | null }[]
  recipes: KoboRecipe[]
}

async function loadKoboGroup(datasetId: string) {
  if (!uuid.safeParse(datasetId).success) throw new Error("Jeu de données introuvable.")
  const ctx = await requireOrg()
  if (ctx.role === "viewer") throw new Error("Action réservée aux analystes et administrateurs.")
  const supabase = await createClient()
  const { data: ds } = await supabase
    .from("datasets")
    .select("id, project_id, kobo_asset_uid")
    .eq("id", datasetId)
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  if (!ds?.kobo_asset_uid) throw new Error("Ce jeu de données ne provient pas de KoboToolbox.")
  const { data: tables } = await supabase
    .from("datasets")
    .select("id, name, source_file_name, kobo_repeat_group, kobo_recipe_id, kobo_connection_id, kobo_synced_at, status")
    .eq("organization_id", ctx.org.id)
    .eq("project_id", ds.project_id)
    .eq("kobo_asset_uid", ds.kobo_asset_uid)
    .order("created_at", { ascending: true })
  const list = tables ?? []
  const main = list.find((t) => t.kobo_repeat_group === null)
  if (!main) throw new Error("La table principale de ce formulaire est introuvable.")
  return { ...ctx, supabase, projectId: ds.project_id, main, tables: list }
}

/** Informations pour « Mettre à jour » : tables du formulaire et recettes du projet. */
export async function getKoboSyncInfoAction(datasetId: string): Promise<ActionResult<KoboSyncInfo>> {
  try {
    const { org, supabase, projectId, main, tables } = await loadKoboGroup(datasetId)
    const [recipes, connections] = await Promise.all([listRecipes(supabase, org.id, projectId), listConnections(supabase, org.id)])
    const conn = connections.find((c) => c.id === main.kobo_connection_id)
    return {
      ok: true,
      data: {
        mainId: main.id,
        formName: main.source_file_name ?? main.name,
        connected: Boolean(conn),
        server: conn?.server_url ?? null,
        syncedAt: main.kobo_synced_at,
        tables: tables.map((t) => ({ id: t.id, name: t.name, repeatGroup: t.kobo_repeat_group, recipeId: t.kobo_recipe_id })),
        recipes,
      },
    }
  } catch (e) {
    return fail(message(e))
  }
}

const syncSchema = z.object({ recipes: z.record(z.string(), uuid.nullable()).default({}) })

/** « Mettre à jour » : réimporte toutes les réponses et rejoue les recettes liées. */
export async function startKoboSyncAction(datasetId: string, input: unknown): Promise<ActionResult<{ jobId: string }>> {
  const parsed = syncSchema.safeParse(input)
  if (!parsed.success) return fail("Options de mise à jour invalides.")
  try {
    const { org, user, supabase, projectId, main, tables } = await loadKoboGroup(datasetId)
    await requireKoboEditor(projectId)
    if (!main.kobo_connection_id) {
      return fail("La connexion KoboToolbox de ce formulaire a été supprimée : reconnectez le compte puis importez de nouveau le formulaire.")
    }
    const { count: running } = await supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", org.id)
      .eq("type", "kobo_sync")
      .in("status", ["en_attente", "en_cours"])
      .eq("payload->>dataset_id", main.id)
    if (running) return fail("Une mise à jour de ce formulaire est déjà en cours.")

    for (const table of tables) {
      if (!(table.id in parsed.data.recipes)) continue
      const recipeId = parsed.data.recipes[table.id]
      if (recipeId === table.kobo_recipe_id) continue
      await assertRecipe(supabase, org.id, projectId, recipeId)
      const { error } = await supabase.from("datasets").update({ kobo_recipe_id: recipeId }).eq("id", table.id).eq("organization_id", org.id)
      if (error) return fail(translateError(error.message))
    }

    const plan = await getPlanState(org.id)
    const jobId = await enqueueJob(
      org.id,
      "kobo_sync",
      { dataset_id: main.id, max_rows: plan.limits.max_rows_per_file ?? null },
      user.id
    )
    await supabase.rpc("log_activity", {
      org_id: org.id,
      action_name: "dataset.kobo_synced",
      entity_name: "datasets",
      target_id: main.id,
      extra: { tables: tables.length },
    })
    return { ok: true, data: { jobId } }
  } catch (e) {
    return fail(message(e))
  }
}

/** Supprime une connexion enregistrée (les jeux de données importés sont conservés). */
export async function deleteKoboConnectionAction(projectId: string, connectionId: string): Promise<ActionResult> {
  try {
    const { org, supabase } = await requireKoboEditor(projectId, { write: false })
    if (!uuid.safeParse(connectionId).success) return fail("Connexion introuvable.")
    const admin = createAdminClient()
    const { error } = await admin.from("kobo_connections").delete().eq("id", connectionId).eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    await supabase.rpc("log_activity", {
      org_id: org.id,
      action_name: "kobo.disconnected",
      entity_name: "kobo_connections",
      target_id: connectionId,
      extra: {},
    })
    return { ok: true }
  } catch (e) {
    return fail(message(e))
  }
}

/** Revalide la page du projet à la fin d'un traitement suivi côté navigateur. */
export async function refreshProjectAction(projectId: string): Promise<void> {
  if (uuid.safeParse(projectId).success) revalidatePath(`/projets/${projectId}`)
}
