"use server"

import { randomUUID } from "node:crypto"
import { z } from "zod"

import { type ActionResult, fail, translateError } from "@/lib/action-result"
import { requireOrg } from "@/lib/auth"
import { EngineError, engineFetch } from "@/lib/engine"
import { checkLimit, incrementUsage } from "@/lib/limits"
import { createClient } from "@/lib/supabase/server"

const PDF_MAX_MB = 20
const message = (e: unknown) => (e instanceof EngineError ? e.message : translateError(e instanceof Error ? e.message : null))

async function requireEditorOrg() {
  const ctx = await requireOrg()
  if (ctx.role === "viewer") throw new Error("Action réservée aux analystes et administrateurs.")
  return ctx
}

/** Prépare l'envoi du PDF dans un dossier temporaire de l'organisation. */
export async function preparePdfAction(size: number): Promise<ActionResult<{ id: string; path: string; token: string }>> {
  try {
    const { org } = await requireEditorOrg()
    if (!Number.isFinite(size) || size <= 0 || size > PDF_MAX_MB * 1024 * 1024) return fail(`Le document dépasse ${PDF_MAX_MB} Mo.`)
    const limit = await checkLimit(org.id, "file_size", size)
    if (!limit.ok) return fail(limit.message)
    const id = randomUUID()
    const path = `${org.id}/outils/${id}/source.pdf`
    const supabase = await createClient()
    const { data, error } = await supabase.storage.from("datasets").createSignedUploadUrl(path)
    if (error || !data) return fail("Impossible de préparer l'envoi du document. Réessayez.")
    return { ok: true, data: { id, path, token: data.token } }
  } catch (e) {
    return fail(message(e))
  }
}

export type PdfResult = {
  pages: number
  warnings: string[]
  tables: { pages: number[]; row_count: number; column_count: number; preview: string[][] }[]
  file: string
}

/** Convertit puis efface le document : rien n'est conservé. */
export async function convertPdfAction(id: string, pages: string, combine: boolean): Promise<ActionResult<PdfResult>> {
  try {
    const { org } = await requireEditorOrg()
    if (!z.string().uuid().safeParse(id).success) return fail("Document introuvable.")
    const data = await engineFetch<PdfResult>("/tools/pdf", {
      organization_id: org.id,
      storage_path: `${org.id}/outils/${id}/source.pdf`,
      pages: String(pages ?? "").slice(0, 200) || null,
      combine: Boolean(combine),
    })
    return { ok: true, data }
  } catch (e) {
    return fail(message(e))
  }
}

const generateSchema = z.object({
  kind: z.enum(["formule", "sql", "regex", "vba", "apps_script"]),
  request: z.string().trim().min(5, "Décrivez votre besoin en quelques mots.").max(2000, "2 000 caractères au maximum."),
})

export async function generateCodeAction(input: unknown): Promise<ActionResult<{ code: string; explanation: string }>> {
  const parsed = generateSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  try {
    const { org, user } = await requireEditorOrg()
    const limit = await checkLimit(org.id, "ai_questions")
    if (!limit.ok) return fail(limit.message)
    const data = await engineFetch<{ code: string; explanation: string }>("/tools/generate", {
      organization_id: org.id,
      user_id: user.id,
      ...parsed.data,
    })
    await incrementUsage(org.id, { ai_questions: 1 })
    return { ok: true, data }
  } catch (e) {
    return fail(message(e))
  }
}
