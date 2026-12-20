import { type NextRequest, NextResponse } from "next/server"

import { getPaymentProvider, type ProviderCode } from "@/lib/payments"

/**
 * Notifications des prestataires de paiement (webhooks).
 * Chaque prestataire vérifie la signature et l'idempotence dans handleWebhook
 * (voir lib/payments/webhook.ts). Le mode manuel n'en reçoit pas : 404.
 *
 * TODO (propriétaire) : l'agrégateur Orange Money n'est pas encore intégré
 * (nom « Cesario » à confirmer, documentation d'API à recevoir).
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/paiements/webhook/[provider]">) {
  const { provider: code } = await ctx.params
  const provider = code === "manuel" || code === "agregateur" ? getPaymentProvider(code as ProviderCode) : null
  if (!provider) {
    return NextResponse.json({ ok: false, message: "Prestataire de paiement inconnu." }, { status: 404 })
  }
  const rawBody = await request.text()
  if (rawBody.length > 100_000) {
    return NextResponse.json({ ok: false, message: "Notification trop volumineuse." }, { status: 413 })
  }
  const result = await provider.handleWebhook({ headers: request.headers, rawBody })
  return NextResponse.json(result.body, { status: result.status })
}
