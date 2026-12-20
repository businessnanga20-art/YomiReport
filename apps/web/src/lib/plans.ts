import "server-only"

import type { PlanLimits } from "@/lib/limits"
import { createClient } from "@/lib/supabase/server"

export type BillingPeriod = 1 | 3 | 12

export const BILLING_PERIODS: { months: BillingPeriod; label: string }[] = [
  { months: 1, label: "1 mois" },
  { months: 3, label: "3 mois" },
  { months: 12, label: "12 mois" },
]

export type Plan = {
  code: string
  name: string
  limits: PlanLimits
  /** Prix TOTAL pour 1, 3 et 12 mois (null = « à définir »). */
  prices: Record<BillingPeriod, number | null>
  currency: string
  active: boolean
  sortOrder: number
}

type PlanRow = {
  code: string
  name: string
  limits: unknown
  price_monthly: number | null
  price_quarterly: number | null
  price_yearly: number | null
  currency: string
  active: boolean
  sort_order: number
}

export function planFromRow(row: PlanRow): Plan {
  const n = (v: number | null) => (v === null || v === undefined ? null : Number(v))
  return {
    code: row.code,
    name: row.name,
    limits: (row.limits ?? {}) as PlanLimits,
    prices: { 1: n(row.price_monthly), 3: n(row.price_quarterly), 12: n(row.price_yearly) },
    currency: row.currency,
    active: row.active,
    sortOrder: row.sort_order,
  }
}

export const PLAN_COLUMNS = "code, name, limits, price_monthly, price_quarterly, price_yearly, currency, active, sort_order"

/**
 * Formules actives, triées, pour la page /tarifs et la page Abonnement.
 * Lisible sans connexion (RLS : plans actifs publics).
 */
export async function getPublicPlans(): Promise<Plan[]> {
  const supabase = await createClient()
  const { data } = await supabase.from("plans").select(PLAN_COLUMNS).eq("active", true).order("sort_order")
  return (data ?? []).map((r) => planFromRow(r as PlanRow))
}

/** Remise d'une période longue par rapport au prix mensuel × nombre de mois (en %, arrondie). */
export function periodDiscount(plan: Plan, months: BillingPeriod): number | null {
  const monthly = plan.prices[1]
  const total = plan.prices[months]
  if (!monthly || !total || months === 1) return null
  const full = monthly * months
  if (total >= full) return null
  return Math.round(((full - total) / full) * 100)
}
