/**
 * Interface commune des moyens de paiement (section 11.3).
 *
 * Seul le mode MANUEL Orange Money est implémenté : le client déclare sa
 * référence de transaction, le super-administrateur valide dans /admin.
 *
 * TODO (propriétaire) : intégration d'un agrégateur Orange Money.
 * Le nom indiqué (« Cesario ») n'est PAS confirmé et aucune documentation d'API
 * n'a été reçue. Ne rien coder avant confirmation du nom exact et réception de
 * la documentation. Il suffira alors d'ajouter une classe qui implémente
 * PaymentProvider (code "agregateur") et de l'enregistrer dans ./index.ts :
 * création du paiement chez l'agrégateur, lecture du statut, et webhook signé
 * (voir ./webhook.ts : vérification HMAC + idempotence par payment_events).
 */

export type ProviderCode = "manuel" | "agregateur"

export type PaymentStatus = "en_attente" | "confirme" | "echoue" | "rembourse"

export type CreatePaymentInput = {
  organizationId: string
  planCode: string
  periodMonths: 1 | 3 | 12
  /** Référence de transaction saisie par le client (mode manuel). */
  reference?: string
  /** Numéro de téléphone ayant payé (mode manuel). */
  phone?: string
}

export type CreatePaymentResult =
  | {
      ok: true
      paymentId: string
      status: PaymentStatus
      amount: number
      currency: string
      /** URL de paiement chez l'agrégateur (absent en mode manuel). */
      redirectUrl?: string
    }
  | { ok: false; error: string }

export type WebhookRequest = {
  headers: Headers
  /** Corps brut, indispensable pour vérifier la signature. */
  rawBody: string
}

export type WebhookResult = {
  /** Code HTTP à renvoyer au prestataire. */
  status: number
  body: { ok: boolean; message: string }
}

export interface PaymentProvider {
  readonly code: ProviderCode
  readonly label: string
  /** Crée (ou déclare) un paiement pour l'organisation. */
  createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult>
  /** Statut actuel d'un paiement. */
  getStatus(paymentId: string): Promise<PaymentStatus | null>
  /**
   * Notification du prestataire. Doit vérifier la signature AVANT toute lecture
   * du contenu, et être idempotente (une même notification traitée une fois).
   */
  handleWebhook(request: WebhookRequest): Promise<WebhookResult>
}
