import { type NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAppContext } from "@/lib/auth"
import { EngineError, engineFetch } from "@/lib/engine"
import { createClient } from "@/lib/supabase/server"

const bodySchema = z.object({
  versionId: z.string().uuid().nullable().optional(),
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).max(1000).default(200),
  sort: z.string().max(300).nullable().optional(),
  direction: z.enum(["asc", "desc"]).default("asc"),
  search: z.string().max(200).nullable().optional(),
  filters: z
    .array(z.object({ column: z.string().max(300), op: z.string().max(20), value: z.unknown().optional() }))
    .max(20)
    .default([]),
  rowIndices: z.array(z.number().int().min(0)).max(10000).nullable().optional(),
})

/** Page de lignes pour la grille : droits vérifiés ici (RLS), calcul par le moteur. */
export async function POST(request: NextRequest, { params }: RouteContext<"/api/donnees/[datasetId]">) {
  const { datasetId } = await params
  const ctx = await getAppContext()
  if (!ctx?.org || !ctx.role) return NextResponse.json({ error: "Connexion requise." }, { status: 401 })
  if (ctx.role === "viewer") return NextResponse.json({ error: "Accès réservé aux analystes." }, { status: 403 })

  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Requête invalide." }, { status: 400 })
  const b = parsed.data

  const supabase = await createClient()
  const { data: dataset } = await supabase
    .from("datasets")
    .select("id, current_version_id")
    .eq("id", datasetId)
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  if (!dataset) return NextResponse.json({ error: "Jeu de données introuvable." }, { status: 404 })
  const versionId = b.versionId || dataset.current_version_id
  const { data: version } = await supabase
    .from("dataset_versions")
    .select("storage_path")
    .eq("id", versionId ?? "")
    .eq("dataset_id", datasetId)
    .maybeSingle()
  if (!version?.storage_path) return NextResponse.json({ error: "Version introuvable." }, { status: 404 })

  try {
    const page = await engineFetch("/data/page", {
      organization_id: ctx.org.id,
      storage_path: version.storage_path,
      offset: b.offset,
      limit: b.limit,
      sort: b.sort ?? null,
      direction: b.direction,
      search: b.search || null,
      filters: b.filters,
      row_indices: b.rowIndices ?? null,
    })
    return NextResponse.json(page)
  } catch (e) {
    const status = e instanceof EngineError ? e.status : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erreur." }, { status })
  }
}
