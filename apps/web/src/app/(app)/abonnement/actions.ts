"use server"

import { revalidatePath } from "next/cache"

import { type ActionResult, fail, fromZodError } from "@/lib/action-result"
import { requireOrg } from "@/lib/auth"
import { declarePaymentSchema } from "@/lib/billing-schemas"
import { formatCurrency } from "@/lib/format"
import { getPaymentProvider } from "@/lib/payments"
import { getPlatformSettings } from "@/lib/platform-settings"
import { createClient } from "@/lib/supabase/server"

/** Déclaration d'un paiement Orange Money (mode manuel), par un administrateur de l'organisation. */
export async function declarePaymentAction(input: unknown): Promise<ActionResult<{ paymentId: string }>> {
  const parsed = declarePaymentSchema.safeParse(input)
  if (!parsed.success) return fromZodError(parsed.error)
  const { org, role } = await requireOrg()
  if (role !== "org_admin") return fail("Seul un administrateur de l'organisation peut déclarer un paiement.")

  const settings = await getPlatformSettings()
  if (!settings.orangeMoneyNumber) {
    return fail("Le paiement Orange Money n'est pas encore ouvert : numéro Orange Money non configuré.")
  }

  const provider = getPaymentProvider("manuel")
  if (!provider) return fail("Ce moyen de paiement n'est pas disponible.")
  const v = parsed.data
  const result = await provider.createPayment({
    organizationId: org.id,
    planCode: v.planCode,
    periodMonths: v.periodMonths as 1 | 3 | 12,
    reference: v.reference,
    phone: v.phone || undefined,
  })
  if (!result.ok) return fail(result.error)

  const supabase = await createClient()
  await supabase.rpc("log_activity", {
    org_id: org.id,
    action_name: "payment.declared",
    entity_name: "payments",
    target_id: result.paymentId,
    extra: { plan: v.planCode, mois: v.periodMonths },
  })
  revalidatePath("/abonnement")
  return {
    ok: true,
    data: { paymentId: result.paymentId },
    message: `Paiement de ${formatCurrency(result.amount, result.currency)} déclaré. Il sera vérifié sous peu ; votre abonnement sera alors activé.`,
  }
}
