"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { type ActionResult, fail, translateError } from "@/lib/action-result"
import { requireOrg } from "@/lib/auth"
import { EngineError, engineFetch } from "@/lib/engine"
import { enqueueJob } from "@/lib/jobs"
import { checkLimit, getPlanState, incrementUsage } from "@/lib/limits"
import { createClient } from "@/lib/supabase/server"

const ACCEPTED = /\.(xlsx|xls|csv|tsv|txt)$/i
const uuid = z.string().uuid()

export type FilePreview = {
  filename: string
  format: string
  size_bytes: number
  sheets: { name: string; rows: number; cols: number; has_merged_cells: boolean; multiple_tables_suspected: boolean }[]
  selected_sheet: string | null
  encoding: string | null
  delimiter: string | null
  decimal_separator: string | null
  header_row: number | null
  columns: string[]
  detected_types: Record<string, string>
  preview_rows: (string | null)[][]
  total_rows: number
  total_columns: number
  warnings: string[]
}

async function requireEditor(projectId: string) {
  if (!uuid.safeParse(projectId).success) throw new Error("Projet introuvable.")
  const ctx = await requireOrg()
  if (ctx.role === "viewer") throw new Error("Les lecteurs ne peuvent pas importer de fichier.")
  const supabase = await createClient()
  const { data: project } = await supabase
    .from("projects")
    .select("id, domain, archived")
    .eq("id", projectId)
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  if (!project) throw new Error("Projet introuvable.")
  if (project.archived) throw new Error("Ce projet est archivé : restaurez-le pour importer un fichier.")
  return { ...ctx, supabase, project }
}

/** Étape 1 : vérifie les limites, crée le jeu de données et une URL d'envoi signée. */
export async function prepareUploadAction(
  projectId: string,
  file: { name: string; size: number }
): Promise<ActionResult<{ datasetId: string; path: string; token: string }>> {
  try {
    const { org, supabase } = await requireEditor(projectId)
    if (!ACCEPTED.test(file.name)) return fail("Format non pris en charge : utilisez un fichier Excel (.xlsx, .xls) ou texte (.csv, .tsv, .txt).")
    for (const [kind, amount] of [
      ["file_size", file.size],
      ["files", 1],
      ["storage", file.size],
    ] as const) {
      const check = await checkLimit(org.id, kind, amount)
      if (!check.ok) return fail(check.message)
    }

    const baseName = file.name.replace(/\.[^.]+$/, "").slice(0, 180) || "Jeu de données"
    const { data: dataset, error } = await supabase
      .from("datasets")
      .insert({
        organization_id: org.id,
        project_id: projectId,
        name: baseName,
        source: "upload",
        source_file_name: file.name.slice(0, 255),
        status: "import_en_cours",
      })
      .select("id")
      .single()
    if (error) return fail(translateError(error.message))

    const safeName = file.name.replace(/[^\w.\-]+/g, "_").slice(-120)
    const path = `${org.id}/${dataset.id}/brut/${safeName}`
    const { data: signed, error: signError } = await supabase.storage.from("datasets").createSignedUploadUrl(path)
    if (signError || !signed) {
      await supabase.from("datasets").delete().eq("id", dataset.id)
      return fail("Impossible de préparer l'envoi du fichier. Réessayez.")
    }
    return { ok: true, data: { datasetId: dataset.id, path, token: signed.token } }
  } catch (e) {
    return fail(e instanceof Error ? e.message : translateError(null))
  }
}

async function getPendingDataset(datasetId: string) {
  if (!uuid.safeParse(datasetId).success) throw new Error("Jeu de données introuvable.")
  const ctx = await requireOrg()
  if (ctx.role === "viewer") throw new Error("Action réservée aux analystes et administrateurs.")
  const supabase = await createClient()
  const { data } = await supabase
    .from("datasets")
    .select("id, project_id, name, source_file_name, status, current_version_id")
    .eq("id", datasetId)
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  if (!data) throw new Error("Jeu de données introuvable.")
  const { data: files } = await supabase.storage.from("datasets").list(`${ctx.org.id}/${datasetId}/brut`)
  const raw = files?.find((f) => f.name !== "meta.json")
  if (!raw) throw new Error("Le fichier n'a pas été reçu. Recommencez l'import.")
  return { ...ctx, supabase, dataset: data, rawPath: `${ctx.org.id}/${datasetId}/brut/${raw.name}`, rawSize: raw.metadata?.size ?? 0 }
}

/** Étape 2 : aperçu (feuilles, encodage, en-tête, 50 premières lignes). */
export async function previewImportAction(
  datasetId: string,
  options: { sheet?: string | null; headerRow?: number | null } = {}
): Promise<ActionResult<FilePreview>> {
  try {
    const { org, dataset, rawPath } = await getPendingDataset(datasetId)
    const preview = await engineFetch<FilePreview>("/preview", {
      organization_id: org.id,
      storage_path: rawPath,
      filename: dataset.source_file_name ?? rawPath.split("/").pop(),
      sheet: options.sheet ?? null,
      header_row: options.headerRow ?? null,
    })
    return { ok: true, data: preview }
  } catch (e) {
    return fail(e instanceof EngineError || e instanceof Error ? e.message : translateError(null))
  }
}

const startSchema = z.object({
  sheets: z.array(z.string()).max(30).default([]),
  headerRow: z.number().int().min(0).max(1000).nullable().default(null),
  encoding: z.string().max(40).nullable().default(null),
  delimiter: z.string().max(2).nullable().default(null),
  name: z.string().trim().min(1).max(200).optional(),
})

/** Étape 3 : lance l'import (une feuille = un jeu de données lié au même projet). */
export async function startImportAction(
  datasetId: string,
  input: unknown
): Promise<ActionResult<{ jobs: { datasetId: string; jobId: string; name: string }[] }>> {
  const parsed = startSchema.safeParse(input)
  if (!parsed.success) return fail("Options d'import invalides.")
  try {
    const { org, user, supabase, dataset, rawPath, rawSize } = await getPendingDataset(datasetId)
    if (dataset.current_version_id) return fail("Ce fichier a déjà été importé.")
    const plan = await getPlanState(org.id)
    const opts = parsed.data
    const sheets = opts.sheets.length ? opts.sheets : [null]
    const jobs: { datasetId: string; jobId: string; name: string }[] = []
    const fileBase = opts.name || dataset.name

    for (const [index, sheet] of sheets.entries()) {
      let targetId = datasetId
      const name = sheet && sheets.length > 1 ? `${fileBase} — ${sheet}` : fileBase
      if (index === 0) {
        await supabase.from("datasets").update({ name, sheet_name: sheet }).eq("id", datasetId)
      } else {
        const { data: extra, error } = await supabase
          .from("datasets")
          .insert({
            organization_id: org.id,
            project_id: dataset.project_id,
            name,
            source: "upload",
            source_file_name: dataset.source_file_name,
            sheet_name: sheet,
            status: "import_en_cours",
          })
          .select("id")
          .single()
        if (error) return fail(translateError(error.message))
        targetId = extra.id
      }
      const jobId = await enqueueJob(
        org.id,
        "import",
        {
          dataset_id: targetId,
          raw_path: rawPath,
          filename: dataset.source_file_name,
          sheet,
          header_row: opts.headerRow,
          encoding: opts.encoding,
          delimiter: opts.delimiter,
          max_rows: plan.limits.max_rows_per_file ?? null,
        },
        user.id
      )
      jobs.push({ datasetId: targetId, jobId, name })
    }

    await incrementUsage(org.id, { files_imported: 1, storage_bytes: rawSize })
    await supabase.rpc("log_activity", {
      org_id: org.id,
      action_name: "dataset.imported",
      entity_name: "datasets",
      target_id: datasetId,
      extra: { sheets: sheets.length },
    })
    revalidatePath(`/projets/${dataset.project_id}`)
    return { ok: true, data: { jobs } }
  } catch (e) {
    return fail(e instanceof Error ? e.message : translateError(null))
  }
}

/** Abandon avant import : supprime le fichier envoyé et le jeu de données vide. */
export async function cancelImportAction(datasetId: string): Promise<ActionResult> {
  try {
    const { supabase, dataset, rawPath } = await getPendingDataset(datasetId)
    if (dataset.current_version_id) return { ok: true }
    await supabase.storage.from("datasets").remove([rawPath])
    await supabase.from("datasets").delete().eq("id", datasetId)
    return { ok: true }
  } catch {
    return { ok: true }
  }
}
