import "server-only"

import { createHmac, timingSafeEqual } from "node:crypto"

import type { Json } from "@/lib/supabase/database.types"
import { createAdminClient } from "@/lib/supabase/admin"
import type { ProviderCode } from "./provider"

/**
 * Vérifie une signature HMAC-SHA256 (hexadécimale) du corps brut, en temps
 * constant. Le secret vient d'une variable d'environnement serveur.
 */
export function verifyHmacSignature(rawBody: string, signature: string | null, secret: string | undefined): boolean {
  if (!signature || !secret) return false
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")
  const given = signature.trim().replace(/^sha256=/i, "").toLowerCase()
  if (given.length !== expected.length || !/^[0-9a-f]+$/.test(given)) return false
  return timingSafeEqual(Buffer.from(given, "hex"), Buffer.from(expected, "hex"))
}

/**
 * Enregistre une notification de paiement une seule fois (clé unique
 * provider + event_id). Renvoie false si elle avait déjà été reçue : l'appelant
 * répond alors 200 sans rien retraiter (idempotence).
 */
export async function recordPaymentEvent(event: {
  provider: ProviderCode
  eventId: string
  organizationId?: string | null
  paymentId?: string | null
  payload: Json
}): Promise<{ firstTime: boolean; id: string | null }> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from("payment_events")
    .insert({
      provider: event.provider,
      event_id: event.eventId,
      organization_id: event.organizationId ?? null,
      payment_id: event.paymentId ?? null,
      payload: event.payload ?? {},
    })
    .select("id")
    .maybeSingle()
  if (error) {
    if (error.code === "23505") return { firstTime: false, id: null }
    throw new Error(error.message)
  }
  return { firstTime: true, id: data?.id ?? null }
}

export async function markPaymentEventProcessed(id: string): Promise<void> {
  const admin = createAdminClient()
  await admin.from("payment_events").update({ processed_at: new Date().toISOString() }).eq("id", id)
}
