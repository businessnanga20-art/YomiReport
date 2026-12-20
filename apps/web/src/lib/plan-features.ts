import type { PlanLimits } from "@/lib/limits"
import { formatBytes, formatNumber } from "@/lib/format"

/** Liste lisible des limites d'une formule (pages Abonnement et Tarifs). */
export function planFeatureList(limits: PlanLimits): string[] {
  const out: string[] = []
  const users = limits.users
  if (users) out.push(users === 1 ? "1 utilisateur" : `${formatNumber(users)} utilisateurs`)
  if (limits.files_per_month) out.push(`${formatNumber(limits.files_per_month)} fichiers importés par mois`)
  if (limits.max_rows_per_file) out.push(`Jusqu'à ${formatNumber(limits.max_rows_per_file)} lignes par fichier`)
  if (limits.ai_questions_per_month) out.push(`${formatNumber(limits.ai_questions_per_month)} questions à l'assistant par mois`)
  if (limits.storage_bytes) out.push(`${formatBytes(limits.storage_bytes)} de stockage`)
  if (limits.kobo) out.push("Connexion KoboToolbox")
  if (limits.script_export) out.push("Export du script Python / R")
  if (limits.custom_logo) out.push("Votre logo sur les rapports")
  return out
}
