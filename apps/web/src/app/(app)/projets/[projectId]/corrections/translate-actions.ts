"use server"

import { z } from "zod"

import { type ActionResult, fail } from "@/lib/action-result"
import { engineFetch } from "@/lib/engine"
import { UUID_RE, editorContext, errorText } from "@/lib/indicators"
import { checkLimit, incrementUsage } from "@/lib/limits"

const schema = z.object({ datasetId: z.string().regex(UUID_RE), column: z.string().min(1, "Choisissez une colonne.").max(300), language: z.enum(["fr", "en", "es", "pt", "ar"]) })

/** Propose la traduction des catégories d'une colonne : rien n'est appliqué avant validation. */
export async function proposeTranslationAction(projectId: string, input: unknown): Promise<ActionResult<Record<string, string>>> {
  const parsed = schema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Choix incomplet.")
  const { datasetId, column, language } = parsed.data
  try {
    const { org, user, supabase } = await editorContext(projectId)
    const { data: dataset } = await supabase.from("datasets").select("current_version_id").eq("id", datasetId).eq("project_id", projectId).maybeSingle()
    if (!dataset?.current_version_id) return fail("Jeu de données introuvable.")
    const [{ data: version }, { data: meta }] = await Promise.all([
      supabase.from("dataset_versions").select("storage_path").eq("id", dataset.current_version_id).maybeSingle(),
      supabase.from("columns").select("is_sensitive").eq("dataset_version_id", dataset.current_version_id).eq("name", column).maybeSingle(),
    ])
    if (!version?.storage_path || !meta) return fail("Cette colonne n'existe plus : rechargez la page.")
    if (meta.is_sensitive) return fail("Cette colonne contient des données personnelles : elle n'est jamais transmise à l'IA.")
    const limit = await checkLimit(org.id, "ai_questions")
    if (!limit.ok) return fail(limit.message)
    const { mapping } = await engineFetch<{ mapping: Record<string, string> }>(
      "/tools/translate",
      { organization_id: org.id, user_id: user.id, storage_path: version.storage_path, column, language },
      { timeoutMs: 180_000 }
    )
    await incrementUsage(org.id, { ai_questions: 1 })
    if (!Object.keys(mapping).length) return fail("Aucune valeur à traduire : la colonne est déjà dans cette langue.")
    return { ok: true, data: mapping }
  } catch (e) {
    return fail(errorText(e))
  }
}
