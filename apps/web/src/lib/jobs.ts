import "server-only"

import { after } from "next/server"

import { wakeEngine } from "@/lib/engine"
import { createAdminClient } from "@/lib/supabase/admin"
import type { Json } from "@/lib/supabase/database.types"

export type JobType = "import" | "audit" | "transform" | "report" | "kobo_sync" | "sheet_sync" | "source_sync" | "automation_run" | "alert_check" | "mission"

/** Ajoute un traitement à la file (écriture technique ; droits vérifiés par l'appelant). */
export async function enqueueJob(
  organizationId: string,
  type: JobType,
  payload: Record<string, unknown>,
  /** null : traitement lancé par une tâche planifiée. */
  createdBy: string | null
): Promise<string> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from("jobs")
    .insert({ organization_id: organizationId, type, payload: payload as { [key: string]: Json }, created_by: createdBy })
    .select("id")
    .single()
  if (error) throw new Error(error.message)
  // Hébergement gratuit : le moteur s'endort sans visite. On le réveille sans faire attendre l'utilisateur.
  after(wakeEngine)
  return data.id
}
