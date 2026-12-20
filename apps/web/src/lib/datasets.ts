import "server-only"

import { notFound } from "next/navigation"
import { cache } from "react"

import { requireOrg } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

/** Jeu de données (et sa version courante ou demandée) de l'organisation courante. */
export const getDataset = cache(async (datasetId: string, versionId?: string | null) => {
  const ctx = await requireOrg()
  if (!/^[0-9a-f-]{36}$/i.test(datasetId)) notFound()
  const supabase = await createClient()
  const { data: dataset } = await supabase
    .from("datasets")
    .select("id, project_id, name, source, source_file_name, sheet_name, domain, current_version_id, row_count, column_count, quality_score, status, created_at, updated_at")
    .eq("id", datasetId)
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  if (!dataset) notFound()
  const wanted = versionId || dataset.current_version_id
  const { data: version } = wanted
    ? await supabase
        .from("dataset_versions")
        .select("id, version_number, storage_path, row_count, column_count, quality_score, note, created_at, parent_version_id")
        .eq("id", wanted)
        .eq("dataset_id", datasetId)
        .maybeSingle()
    : { data: null }
  return { ...ctx, supabase, dataset, version }
})
