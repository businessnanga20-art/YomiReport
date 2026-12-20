import "server-only"

import { ManualOrangeMoneyProvider } from "./manual-orange-money"
import type { PaymentProvider, ProviderCode } from "./provider"

export type { PaymentProvider, ProviderCode } from "./provider"

/**
 * Moyens de paiement disponibles. Seul le mode manuel existe en V1.
 * TODO (propriétaire) : ajouter ici l'agrégateur Orange Money une fois son nom
 * exact confirmé et sa documentation reçue (voir ./provider.ts).
 */
const providers: Partial<Record<ProviderCode, PaymentProvider>> = {
  manuel: new ManualOrangeMoneyProvider(),
}

export function getPaymentProvider(code: ProviderCode = "manuel"): PaymentProvider | null {
  return providers[code] ?? null
}
