import type { z } from "zod"

/** Résultat standard d'une action serveur : jamais d'exception vers le navigateur. */
export type ActionResult<T = undefined> =
  | { ok: true; data?: T; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }

export function fail(error: string, fieldErrors?: Record<string, string>): ActionResult<never> {
  return { ok: false, error, fieldErrors }
}

export function fromZodError(error: z.ZodError): ActionResult<never> {
  const fieldErrors: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = issue.path.join(".")
    if (key && !fieldErrors[key]) fieldErrors[key] = issue.message
  }
  return { ok: false, error: "Certains champs sont à corriger.", fieldErrors }
}

/** Traduit les erreurs Supabase / Postgres courantes en français clair. */
export function translateError(message: string | undefined | null): string {
  const m = (message ?? "").toLowerCase()
  if (!m) return "Une erreur inattendue s'est produite. Réessayez dans un instant."
  if (m.includes("invalid login credentials")) return "Adresse e-mail ou mot de passe incorrect."
  if (m.includes("email not confirmed"))
    return "Votre adresse e-mail n'est pas encore confirmée. Ouvrez le lien reçu par e-mail."
  if (m.includes("user already registered") || m.includes("already been registered"))
    return "Un compte existe déjà avec cette adresse. Connectez-vous ou réinitialisez votre mot de passe."
  if (m.includes("rate limit") || m.includes("too many"))
    return "Trop de tentatives en peu de temps. Patientez quelques minutes puis réessayez."
  if (m.includes("password should") || m.includes("weak password"))
    return "Ce mot de passe est trop faible. Utilisez au moins 8 caractères variés."
  if (m.includes("same password") || m.includes("should be different"))
    return "Le nouveau mot de passe doit être différent de l'ancien."
  if (m.includes("expired") && m.includes("link")) return "Ce lien a expiré. Demandez-en un nouveau."
  if (m.includes("row-level security") || m.includes("permission denied") || m.includes("42501"))
    return "Vous n'avez pas les droits nécessaires pour cette action."
  if (m.includes("duplicate key") && m.includes("invitations_pending_unique"))
    return "Une invitation est déjà en attente pour cette adresse."
  if (m.includes("duplicate key")) return "Cet élément existe déjà."
  if (m.includes("doit conserver au moins un administrateur"))
    return "L'organisation doit conserver au moins un administrateur."
  if (m.includes("fetch failed") || m.includes("network"))
    return "Impossible de joindre le serveur. Vérifiez votre connexion internet."
  // Messages déjà rédigés en français par nos fonctions SQL.
  if (/[éèàçù]/.test(message ?? "") || (message ?? "").endsWith(".")) return message as string
  return "Une erreur inattendue s'est produite. Réessayez dans un instant."
}
