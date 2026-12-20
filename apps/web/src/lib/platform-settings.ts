import "server-only"

import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

/** Monnaies d'affichage des prix. GNF = monnaie de référence des formules. */
export const DISPLAY_CURRENCIES = ["GNF", "XOF", "EUR", "USD"] as const
export type DisplayCurrency = (typeof DISPLAY_CURRENCIES)[number]

/** Combien d'unités de GNF vaut 1 unité de chaque monnaie (réglable dans /admin). */
export type ExchangeRates = Partial<Record<DisplayCurrency, number>>

export type PlatformSettings = {
  orangeMoneyNumber: string | null
  orangeMoneyHolder: string | null
  exchangeRates: ExchangeRates
  maintenanceMode: boolean
  maintenanceMessage: string | null
  aiCostAlertUsd: number
  invoiceIssuerName: string
  invoiceIssuerDetails: string | null
}

const DEFAULTS: PlatformSettings = {
  orangeMoneyNumber: null,
  orangeMoneyHolder: null,
  exchangeRates: { GNF: 1 },
  maintenanceMode: false,
  maintenanceMessage: null,
  aiCostAlertUsd: 50,
  invoiceIssuerName: "YomiReport",
  invoiceIssuerDetails: null,
}

type Row = {
  orange_money_number: string | null
  orange_money_holder: string | null
  exchange_rates: unknown
  maintenance_mode: boolean
  maintenance_message: string | null
  ai_cost_alert_usd: number
  invoice_issuer_name: string
  invoice_issuer_details: string | null
}

function fromRow(row: Row | null): PlatformSettings {
  if (!row) return DEFAULTS
  const rates: ExchangeRates = { GNF: 1 }
  if (row.exchange_rates && typeof row.exchange_rates === "object") {
    for (const c of DISPLAY_CURRENCIES) {
      const v = Number((row.exchange_rates as Record<string, unknown>)[c])
      if (Number.isFinite(v) && v > 0) rates[c] = v
    }
  }
  return {
    orangeMoneyNumber: row.orange_money_number?.trim() || null,
    orangeMoneyHolder: row.orange_money_holder?.trim() || null,
    exchangeRates: rates,
    maintenanceMode: row.maintenance_mode,
    maintenanceMessage: row.maintenance_message,
    aiCostAlertUsd: Number(row.ai_cost_alert_usd),
    invoiceIssuerName: row.invoice_issuer_name,
    invoiceIssuerDetails: row.invoice_issuer_details,
  }
}

const COLUMNS =
  "orange_money_number, orange_money_holder, exchange_rates, maintenance_mode, maintenance_message, ai_cost_alert_usd, invoice_issuer_name, invoice_issuer_details"

/** Réglages de la plateforme (lecture avec les droits de l'utilisateur ; rien de secret). */
export async function getPlatformSettings(): Promise<PlatformSettings> {
  const supabase = await createClient()
  const { data } = await supabase.from("platform_settings").select(COLUMNS).eq("id", true).maybeSingle()
  return fromRow(data as Row | null)
}

/** Même lecture hors requête utilisateur (tâches planifiées, génération de facture). */
export async function getPlatformSettingsAsServer(): Promise<PlatformSettings> {
  const admin = createAdminClient()
  const { data } = await admin.from("platform_settings").select(COLUMNS).eq("id", true).maybeSingle()
  return fromRow(data as Row | null)
}

/** Conversion indicative d'un montant pour l'affichage. Null si le taux manque. */
export function convertAmount(amount: number, from: string, to: string, rates: ExchangeRates): number | null {
  if (from === to) return amount
  const rFrom = from === "GNF" ? 1 : rates[from as DisplayCurrency]
  const rTo = to === "GNF" ? 1 : rates[to as DisplayCurrency]
  if (!rFrom || !rTo) return null
  return (amount * rFrom) / rTo
}
