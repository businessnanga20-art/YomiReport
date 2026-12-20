import { z } from "zod"

/** Schémas partagés navigateur / serveur. Messages en français. */

export const CURRENCIES = [
  { value: "GNF", label: "Franc guinéen (GNF)" },
  { value: "XOF", label: "Franc CFA (XOF)" },
  { value: "EUR", label: "Euro (EUR)" },
  { value: "USD", label: "Dollar américain (USD)" },
] as const

export const COUNTRIES = [
  { value: "GN", label: "Guinée" },
  { value: "SN", label: "Sénégal" },
  { value: "CI", label: "Côte d'Ivoire" },
  { value: "ML", label: "Mali" },
  { value: "BF", label: "Burkina Faso" },
  { value: "NE", label: "Niger" },
  { value: "BJ", label: "Bénin" },
  { value: "TG", label: "Togo" },
  { value: "CM", label: "Cameroun" },
  { value: "MR", label: "Mauritanie" },
  { value: "SL", label: "Sierra Leone" },
  { value: "LR", label: "Liberia" },
  { value: "CD", label: "RD Congo" },
  { value: "MA", label: "Maroc" },
  { value: "TN", label: "Tunisie" },
  { value: "FR", label: "France" },
  { value: "BE", label: "Belgique" },
  { value: "RO", label: "Roumanie" },
  { value: "CA", label: "Canada" },
  { value: "US", label: "États-Unis" },
] as const

export const DOMAINS = [
  { value: "ventes", label: "Ventes" },
  { value: "rh", label: "Ressources humaines" },
  { value: "finance", label: "Finance" },
  { value: "stocks", label: "Stocks" },
  { value: "clients", label: "Clients" },
  { value: "suivi_evaluation", label: "Suivi-évaluation" },
  { value: "sante", label: "Santé" },
  { value: "education", label: "Éducation" },
  { value: "production", label: "Production" },
  { value: "autre", label: "Autre" },
] as const

export const ROLE_OPTIONS = [
  { value: "org_admin", label: "Administrateur", hint: "Tout gérer : membres, abonnement, projets, réglages." },
  { value: "analyst", label: "Analyste", hint: "Importer, auditer, corriger, analyser, créer des rapports." },
  { value: "viewer", label: "Lecteur", hint: "Consulter les tableaux de bord et télécharger les rapports." },
] as const

const currencyValues = CURRENCIES.map((c) => c.value) as [string, ...string[]]
const domainValues = DOMAINS.map((d) => d.value) as [string, ...string[]]

const email = z
  .string()
  .trim()
  .min(1, "Indiquez votre adresse e-mail.")
  .email("Cette adresse e-mail n'est pas valide.")
  .transform((v) => v.toLowerCase())

const password = z
  .string()
  .min(8, "Le mot de passe doit contenir au moins 8 caractères.")
  .max(72, "Le mot de passe est trop long (72 caractères maximum).")

export const signInSchema = z.object({
  email,
  password: z.string().min(1, "Indiquez votre mot de passe."),
})

export const signUpSchema = z.object({
  fullName: z.string().trim().min(2, "Indiquez votre nom complet.").max(120, "120 caractères maximum."),
  email,
  password,
  organizationName: z
    .string()
    .trim()
    .max(120, "120 caractères maximum.")
    .optional()
    .or(z.literal("")),
  country: z.string().regex(/^[A-Z]{2}$/, "Choisissez un pays."),
  currency: z.enum(currencyValues, { error: "Choisissez une monnaie." }),
  invitationToken: z.string().optional().or(z.literal("")),
})

export const forgotPasswordSchema = z.object({ email })

export const newPasswordSchema = z
  .object({ password, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    path: ["confirm"],
    message: "Les deux mots de passe ne correspondent pas.",
  })

export const organizationCreateSchema = z.object({
  name: z.string().trim().min(2, "Indiquez le nom de l'organisation.").max(120, "120 caractères maximum."),
  country: z.string().regex(/^[A-Z]{2}$/, "Choisissez un pays."),
  currency: z.enum(currencyValues, { error: "Choisissez une monnaie." }),
})

export const organizationSettingsSchema = z.object({
  name: z.string().trim().min(2, "Indiquez le nom de l'organisation.").max(120, "120 caractères maximum."),
  country: z.string().regex(/^[A-Z]{2}$/, "Choisissez un pays."),
  defaultCurrency: z.enum(currencyValues, { error: "Choisissez une monnaie." }),
  brandColor: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, "Couleur au format #RRVVBB, par exemple #4338CA.")
    .or(z.literal("")),
  dataRetentionDays: z.coerce
    .number({ error: "Indiquez un nombre de jours." })
    .int("Nombre entier attendu.")
    .min(7, "7 jours minimum.")
    .max(3650, "3 650 jours maximum (10 ans)."),
})

export const projectSchema = z.object({
  name: z.string().trim().min(1, "Donnez un nom au projet.").max(120, "120 caractères maximum."),
  description: z.string().trim().max(2000, "2 000 caractères maximum.").optional().or(z.literal("")),
  domain: z.enum(domainValues, { error: "Choisissez un domaine." }),
})

export const invitationSchema = z.object({
  email,
  role: z.enum(["org_admin", "analyst", "viewer"], { error: "Choisissez un rôle." }),
})

export const profileSchema = z.object({
  fullName: z.string().trim().min(2, "Indiquez votre nom complet.").max(120, "120 caractères maximum."),
  phone: z.string().trim().max(32, "32 caractères maximum.").optional().or(z.literal("")),
})

export type SignInValues = z.infer<typeof signInSchema>
export type SignUpValues = z.infer<typeof signUpSchema>
export type ProjectValues = z.infer<typeof projectSchema>

export function domainLabel(value: string | null | undefined): string {
  return DOMAINS.find((d) => d.value === value)?.label ?? "Autre"
}

/** N'accepte que les chemins internes (évite les redirections ouvertes). */
export function safeNext(value: string | null | undefined, fallback = "/projets"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback
  return value
}
