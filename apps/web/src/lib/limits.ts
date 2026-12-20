import "server-only"

import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

/** Limites d'une formule (table plans.limits, modifiable depuis /admin). */
export type PlanLimits = {
  trial_days?: number
  users?: number
  files_per_month?: number
  max_rows_per_file?: number
  max_file_mb?: number
  ai_questions_per_month?: number
  storage_bytes?: number
  kobo?: boolean
  script_export?: boolean
  custom_logo?: boolean
}

export type Usage = {
  period: string
  files_imported: number
  rows_processed: number
  ai_questions: number
  reports_generated: number
  storage_bytes: number
}

export type PlanState = {
  planCode: string
  planName: string
  status: "essai" | "actif" | "expire" | "suspendu"
  periodEnd: string
  /** Abonnement expiré ou suspendu : consultation seulement. */
  readOnly: boolean
  limits: PlanLimits
  usage: Usage
  members: number
}

export type LimitKind = "files" | "ai_questions" | "users" | "storage" | "rows" | "file_size"
export type Feature = "kobo" | "script_export" | "custom_logo"

export function currentPeriod(date = new Date()): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`
}

const EMPTY_USAGE = (period: string): Usage => ({
  period,
  files_imported: 0,
  rows_processed: 0,
  ai_questions: 0,
  reports_generated: 0,
  storage_bytes: 0,
})

/** État de l'abonnement et consommation du mois (lecture avec les droits de l'utilisateur). */
export async function getPlanState(organizationId: string): Promise<PlanState> {
  const supabase = await createClient()
  const period = currentPeriod()
  const [{ data: sub }, { data: usage }, { count: members }] = await Promise.all([
    supabase
      .from("subscriptions")
      .select("plan_code, status, current_period_end, plans ( name, limits )")
      .eq("organization_id", organizationId)
      .maybeSingle(),
    supabase
      .from("usage_counters")
      .select("period, files_imported, rows_processed, ai_questions, reports_generated, storage_bytes")
      .eq("organization_id", organizationId)
      .eq("period", period)
      .maybeSingle(),
    supabase
      .from("memberships")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId),
  ])

  const plan = (sub?.plans ?? null) as unknown as { name: string; limits: PlanLimits } | null
  let status = (sub?.status ?? "expire") as PlanState["status"]
  const periodEnd = sub?.current_period_end ?? new Date(0).toISOString()
  // Échéance dépassée : expiré même si la tâche planifiée n'est pas encore passée.
  if ((status === "essai" || status === "actif") && new Date(periodEnd).getTime() < Date.now()) {
    status = "expire"
  }

  return {
    planCode: sub?.plan_code ?? "gratuit",
    planName: plan?.name ?? "Gratuit",
    status,
    periodEnd,
    readOnly: status === "expire" || status === "suspendu",
    limits: plan?.limits ?? {},
    usage: (usage as Usage | null) ?? EMPTY_USAGE(period),
    members: members ?? 0,
  }
}

const LIMIT_MESSAGES: Record<LimitKind, string> = {
  files: "Vous avez atteint le nombre de fichiers importables ce mois-ci avec votre formule.",
  ai_questions: "Vous avez atteint le nombre de questions à l'assistant pour ce mois avec votre formule.",
  users: "Vous avez atteint le nombre d'utilisateurs prévu par votre formule.",
  storage: "L'espace de stockage de votre formule est plein.",
  rows: "Ce fichier dépasse le nombre de lignes autorisé par votre formule.",
  file_size: "Ce fichier dépasse la taille autorisée par votre formule.",
}

/**
 * Vérifie une limite avant une action. `amount` = quantité ajoutée par l'action
 * (1 fichier, 1 question, n lignes, n octets…). Blocage doux à 100 %.
 */
export async function checkLimit(
  organizationId: string,
  kind: LimitKind,
  amount = 1
): Promise<{ ok: true; warning?: string } | { ok: false; message: string }> {
  const state = await getPlanState(organizationId)
  if (state.readOnly) {
    return {
      ok: false,
      message:
        state.status === "suspendu"
          ? "L'abonnement de votre organisation est suspendu : vos données restent consultables, mais rien ne peut être modifié."
          : "L'abonnement de votre organisation a expiré : vos données restent consultables en lecture seule. Renouvelez-le depuis la page Abonnement.",
    }
  }
  const { limits, usage } = state
  const pairs: Record<LimitKind, [number | undefined, number]> = {
    files: [limits.files_per_month, usage.files_imported + amount],
    ai_questions: [limits.ai_questions_per_month, usage.ai_questions + amount],
    users: [limits.users, state.members + amount],
    storage: [limits.storage_bytes, usage.storage_bytes + amount],
    rows: [limits.max_rows_per_file, amount],
    file_size: [limits.max_file_mb ? limits.max_file_mb * 1024 * 1024 : undefined, amount],
  }
  const [max, next] = pairs[kind]
  if (max === undefined || max === null) return { ok: true }
  if (next > max) {
    return { ok: false, message: `${LIMIT_MESSAGES[kind]} Passez à une formule supérieure depuis la page Abonnement.` }
  }
  if (next >= max * 0.8 && kind !== "rows" && kind !== "file_size") {
    return { ok: true, warning: "Vous avez utilisé plus de 80 % de votre limite mensuelle." }
  }
  return { ok: true }
}

/** Refuse toute modification quand l'abonnement est expiré ou suspendu. */
export async function checkWritable(organizationId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const state = await getPlanState(organizationId)
  if (!state.readOnly) return { ok: true }
  return {
    ok: false,
    message:
      "L'abonnement de votre organisation n'est plus actif : vos données restent consultables en lecture seule. Renouvelez-le depuis la page Abonnement.",
  }
}

export async function hasFeature(organizationId: string, feature: Feature): Promise<boolean> {
  const state = await getPlanState(organizationId)
  return Boolean(state.limits[feature])
}

/** Incrémente les compteurs du mois (écriture technique, service_role). */
export async function incrementUsage(
  organizationId: string,
  delta: Partial<Omit<Usage, "period">>
): Promise<void> {
  const admin = createAdminClient()
  const period = currentPeriod()
  const { data } = await admin
    .from("usage_counters")
    .select("id, files_imported, rows_processed, ai_questions, reports_generated, storage_bytes")
    .eq("organization_id", organizationId)
    .eq("period", period)
    .maybeSingle()
  const base = data ?? { ...EMPTY_USAGE(period), id: null }
  const next = {
    files_imported: base.files_imported + (delta.files_imported ?? 0),
    rows_processed: Number(base.rows_processed) + (delta.rows_processed ?? 0),
    ai_questions: base.ai_questions + (delta.ai_questions ?? 0),
    reports_generated: base.reports_generated + (delta.reports_generated ?? 0),
    storage_bytes: Math.max(0, Number(base.storage_bytes) + (delta.storage_bytes ?? 0)),
  }
  if (data?.id) {
    await admin.from("usage_counters").update(next).eq("id", data.id)
  } else {
    await admin
      .from("usage_counters")
      .upsert({ organization_id: organizationId, period, ...next }, { onConflict: "organization_id,period" })
  }
}
