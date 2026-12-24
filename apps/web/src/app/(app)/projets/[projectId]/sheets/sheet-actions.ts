"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { type ActionResult, fail, translateError } from "@/lib/action-result"
import { engineFetch } from "@/lib/engine"
import { UUID_RE, editorContext, errorText } from "@/lib/indicators"
import { enqueueJob } from "@/lib/jobs"
import { checkLimit, getPlanState, incrementUsage } from "@/lib/limits"

const LINK_ERROR = "Collez le lien complet d'une feuille Google Sheets (https://docs.google.com/spreadsheets/d/…)."

/** Identifiants extraits du lien ; l'adresse elle-même n'est jamais appelée. */
function parseLink(link: string): { id: string; gid: string | null } | null {
  let url: URL
  try {
    url = new URL(link.trim())
  } catch {
    return null
  }
  const id = /^\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,120})(?:\/|$)/.exec(url.pathname)?.[1]
  if (url.hostname !== "docs.google.com" || !id) return null
  const gid = /(?:^|[#&?])gid=(\d{1,15})(?:&|$)/.exec(url.hash)?.[1] ?? url.searchParams.get("gid")
  return { id, gid: gid && /^\d{1,15}$/.test(gid) ? gid : null }
}

export type SheetPreview = { title: string | null; rows: number; columns: string[] }

async function check(orgId: string, sheet: { id: string; gid: string | null }) {
  return engineFetch<SheetPreview & { size_bytes: number }>("/sheets/check", { organization_id: orgId, sheet_id: sheet.id, gid: sheet.gid }, { timeoutMs: 90_000 })
}

export async function checkSheetAction(projectId: string, link: string): Promise<ActionResult<SheetPreview>> {
  const sheet = parseLink(String(link ?? ""))
  if (!sheet) return fail(LINK_ERROR)
  try {
    const { org } = await editorContext(projectId)
    const { title, rows, columns } = await check(org.id, sheet)
    return { ok: true, data: { title, rows, columns } }
  } catch (e) {
    return fail(errorText(e))
  }
}

const connectSchema = z.object({
  link: z.string().max(2000),
  name: z.string().trim().min(1, "Donnez un nom au jeu de données.").max(200, "200 caractères au maximum."),
  auto: z.boolean(),
})

export async function connectSheetAction(projectId: string, input: unknown): Promise<ActionResult> {
  const parsed = connectSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? LINK_ERROR)
  const sheet = parseLink(parsed.data.link)
  if (!sheet) return fail(LINK_ERROR)
  try {
    const { org, user, supabase } = await editorContext(projectId)
    const info = await check(org.id, sheet)
    for (const [kind, amount] of [
      ["file_size", info.size_bytes],
      ["rows", info.rows],
      ["files", 1],
      ["storage", info.size_bytes],
    ] as const) {
      const limit = await checkLimit(org.id, kind, amount)
      if (!limit.ok) return fail(limit.message)
    }
    const { data: dataset, error } = await supabase
      .from("datasets")
      .insert({
        organization_id: org.id,
        project_id: projectId,
        name: parsed.data.name,
        source: "google_sheets",
        source_file_name: info.title ?? "Google Sheets",
        sheet_id: sheet.id,
        sheet_gid: sheet.gid,
        sheet_auto: parsed.data.auto,
        status: "import_en_cours",
      })
      .select("id")
      .single()
    if (error) {
      return fail(error.code === "23505" ? "Cette feuille est déjà connectée à ce projet : utilisez « Actualiser » sur son jeu de données." : translateError(error.message))
    }
    await queue(org.id, dataset.id, user.id)
    await incrementUsage(org.id, { files_imported: 1, storage_bytes: info.size_bytes })
    await supabase.rpc("log_activity", { org_id: org.id, action_name: "dataset.sheet_imported", entity_name: "datasets", target_id: dataset.id })
    revalidatePath(`/projets/${projectId}`)
    return { ok: true, message: "Feuille connectée : l'import est lancé." }
  } catch (e) {
    return fail(errorText(e))
  }
}

async function queue(orgId: string, datasetId: string, userId: string, type: "sheet_sync" | "source_sync" = "sheet_sync") {
  const plan = await getPlanState(orgId)
  return enqueueJob(orgId, type, { dataset_id: datasetId, max_rows: plan.limits.max_rows_per_file ?? null }, userId)
}

async function sheetDataset(projectId: string, datasetId: string) {
  if (!UUID_RE.test(datasetId)) throw new Error("Jeu de données introuvable.")
  const ctx = await editorContext(projectId)
  const { data } = await ctx.supabase
    .from("datasets")
    .select("id, source")
    .eq("id", datasetId)
    .eq("project_id", projectId)
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  if (!data || !["google_sheets", "connection", "public"].includes(data.source)) throw new Error("Ce jeu de données ne provient pas d'une source connectée.")
  return { ...ctx, type: data.source === "google_sheets" ? ("sheet_sync" as const) : ("source_sync" as const) }
}

export async function refreshSheetAction(projectId: string, datasetId: string): Promise<ActionResult<{ jobId: string }>> {
  try {
    const { org, user, supabase, type } = await sheetDataset(projectId, datasetId)
    const { data: running } = await supabase
      .from("jobs")
      .select("id")
      .eq("organization_id", org.id)
      .eq("type", type)
      .eq("payload->>dataset_id", datasetId)
      .in("status", ["en_attente", "en_cours"])
      .limit(1)
    return { ok: true, data: { jobId: running?.[0]?.id ?? (await queue(org.id, datasetId, user.id, type)) } }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function setSheetAutoAction(projectId: string, datasetId: string, auto: boolean): Promise<ActionResult> {
  try {
    const { org, supabase } = await sheetDataset(projectId, datasetId)
    const { error } = await supabase.from("datasets").update({ sheet_auto: Boolean(auto) }).eq("id", datasetId).eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    revalidatePath(`/projets/${projectId}`)
    return { ok: true, message: auto ? "Actualisation quotidienne activée." : "Actualisation quotidienne arrêtée." }
  } catch (e) {
    return fail(errorText(e))
  }
}
