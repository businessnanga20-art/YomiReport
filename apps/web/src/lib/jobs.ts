import "server-only"

import { createAdminClient } from "@/lib/supabase/admin"
import type { Json } from "@/lib/supabase/database.types"

export type JobType = "import" | "audit" | "transform" | "report" | "kobo_sync" | "mission"

/** Ajoute un traitement à la file (écriture technique ; droits vérifiés par l'appelant). */
export async function enqueueJob(
  organizationId: string,
  type: JobType,
  payload: Record<string, unknown>,
  createdBy: string
): Promise<string> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from("jobs")
    .insert({ organization_id: organizationId, type, payload: payload as { [key: string]: Json }, created_by: createdBy })
    .select("id")
    .single()
  if (error) throw new Error(error.message)
  return data.id
}
