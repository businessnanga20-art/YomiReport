import "server-only"

export type EmailMessage = {
  to: string | string[]
  subject: string
  /** Texte brut (toujours fourni, lisible partout). */
  text: string
}

export type EmailResult = { sent: boolean; reason?: string }

/**
 * Envoi d'e-mails transactionnels (rappels d'expiration, factures, invitations).
 *
 * TODO (propriétaire) : aucun fournisseur d'e-mail n'est encore configuré.
 * Brancher ici le fournisseur choisi (Resend, Brevo, Postmark…) avec une clé
 * serveur (jamais NEXT_PUBLIC_). En attendant :
 *  - en développement, le message est seulement écrit dans la console du serveur ;
 *  - en production, rien n'est envoyé et un avertissement est journalisé.
 * Les e-mails d'authentification (confirmation, mot de passe) restent envoyés
 * par Supabase Auth, indépendamment de cette fonction.
 */
export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  const recipients = Array.isArray(message.to) ? message.to : [message.to]
  if (recipients.length === 0) return { sent: false, reason: "Aucun destinataire." }

  if (process.env.NODE_ENV !== "production") {
    console.info(
      `[e-mail · développement] À : ${recipients.join(", ")}\nObjet : ${message.subject}\n\n${message.text}\n`
    )
    return { sent: false, reason: "Mode développement : e-mail affiché dans la console." }
  }

  console.warn(`[e-mail] Aucun fournisseur configuré : « ${message.subject} » non envoyé (${recipients.length} destinataire(s)).`)
  return { sent: false, reason: "Aucun fournisseur d'e-mail configuré." }
}
