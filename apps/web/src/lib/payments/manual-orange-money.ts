import "server-only"

import { translateError } from "@/lib/action-result"
import { createClient } from "@/lib/supabase/server"
import type {
  CreatePaymentInput,
  CreatePaymentResult,
  PaymentProvider,
  PaymentStatus,
  WebhookResult,
} from "./provider"

/**
 * Orange Money en mode manuel : le client paie au numéro affiché, puis déclare
 * la référence de transaction. Le paiement reste « en attente » jusqu'à la
 * validation du super-administrateur (public.confirm_payment).
 *
 * Le montant n'est jamais fourni par le navigateur : la base l'impose à partir
 * du prix de la formule (déclencheur payments_enforce_amount).
 */
export class ManualOrangeMoneyProvider implements PaymentProvider {
  readonly code = "manuel" as const
  readonly label = "Orange Money (validation manuelle)"

  async createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    const reference = input.reference?.trim()
    if (!reference) return { ok: false, error: "Indiquez la référence de la transaction Orange Money." }

    // Droits de l'utilisateur : seule la RLS (org_admin) autorise la déclaration.
    const supabase = await createClient()
    const { count } = await supabase
      .from("payments")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", input.organizationId)
      .eq("status", "en_attente")
    if ((count ?? 0) > 0) {
      return {
        ok: false,
        error: "Un paiement est déjà en attente de validation. Patientez jusqu'à sa vérification avant d'en déclarer un autre.",
      }
    }

    const { data, error } = await supabase
      .from("payments")
      .insert({
        organization_id: input.organizationId,
        plan_code: input.planCode,
        period_months: input.periodMonths,
        // Valeur provisoire : remplacée par le prix de la formule côté base.
        amount: 1,
        provider_reference: reference,
        phone: input.phone?.trim() || null,
      })
      .select("id, status, amount, currency")
      .single()

    if (error) {
      if (error.code === "23505") {
        return { ok: false, error: "Cette référence de transaction a déjà été déclarée." }
      }
      return { ok: false, error: translateError(error.message) }
    }
    return {
      ok: true,
      paymentId: data.id,
      status: data.status as PaymentStatus,
      amount: Number(data.amount),
      currency: data.currency,
    }
  }

  async getStatus(paymentId: string): Promise<PaymentStatus | null> {
    const supabase = await createClient()
    const { data } = await supabase.from("payments").select("status").eq("id", paymentId).maybeSingle()
    return (data?.status as PaymentStatus | undefined) ?? null
  }

  async handleWebhook(): Promise<WebhookResult> {
    // Pas de notification en mode manuel : la validation se fait dans /admin.
    return { status: 404, body: { ok: false, message: "Ce moyen de paiement n'envoie pas de notification." } }
  }
}
