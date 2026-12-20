import { z } from "zod"

/** Schémas partagés navigateur / serveur : abonnement, paiements, /admin. Messages en français. */

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  en_attente: "En attente",
  confirme: "Confirmé",
  echoue: "Refusé",
  rembourse: "Remboursé",
}

export const SUBSCRIPTION_STATUS_LABELS: Record<string, string> = {
  essai: "Essai",
  actif: "Actif",
  expire: "Expiré",
  suspendu: "Suspendu",
}

export const declarePaymentSchema = z.object({
  planCode: z.string().regex(/^[a-z_]+$/, "Choisissez une formule."),
  periodMonths: z.coerce.number().refine((v) => v === 1 || v === 3 || v === 12, "Choisissez une durée."),
  reference: z
    .string()
    .trim()
    .min(4, "Indiquez la référence de la transaction (au moins 4 caractères).")
    .max(100, "100 caractères maximum.")
    .regex(/^[A-Za-z0-9.\-_/ ]+$/, "Lettres, chiffres, points et tirets uniquement."),
  phone: z
    .string()
    .trim()
    .max(32, "32 caractères maximum.")
    .regex(/^[+0-9 ()-]*$/, "Numéro de téléphone invalide.")
    .optional()
    .or(z.literal("")),
})

const optionalPrice = z
  .union([z.literal(""), z.coerce.number().min(0, "Prix positif attendu.").max(1_000_000_000_000, "Montant trop élevé.")])
  .transform((v) => (v === "" ? null : v))

const optionalInt = (max: number) =>
  z
    .union([z.literal(""), z.coerce.number().int("Nombre entier attendu.").min(0, "Valeur positive attendue.").max(max, "Valeur trop élevée.")])
    .transform((v) => (v === "" ? null : v))

export const planSettingsSchema = z.object({
  code: z.string().regex(/^[a-z_]+$/),
  name: z.string().trim().min(1, "Indiquez un nom.").max(60, "60 caractères maximum."),
  currency: z.enum(["GNF", "XOF", "EUR", "USD"], { error: "Choisissez une monnaie." }),
  active: z.boolean(),
  priceMonthly: optionalPrice,
  priceQuarterly: optionalPrice,
  priceYearly: optionalPrice,
  trialDays: optionalInt(365),
  users: optionalInt(10_000),
  filesPerMonth: optionalInt(1_000_000),
  maxRowsPerFile: optionalInt(100_000_000),
  maxFileMb: optionalInt(10_000),
  aiQuestionsPerMonth: optionalInt(10_000_000),
  storageMb: optionalInt(100_000_000),
  kobo: z.boolean(),
  scriptExport: z.boolean(),
  customLogo: z.boolean(),
})

const rate = z.coerce.number().positive("Taux positif attendu.").max(1_000_000, "Taux trop élevé.")

export const platformSettingsSchema = z.object({
  orangeMoneyNumber: z
    .string()
    .trim()
    .max(32, "32 caractères maximum.")
    .regex(/^[+0-9 ()-]*$/, "Numéro de téléphone invalide."),
  orangeMoneyHolder: z.string().trim().max(120, "120 caractères maximum."),
  rateXof: rate,
  rateEur: rate,
  rateUsd: rate,
  aiCostAlertUsd: z.coerce.number().min(0, "Valeur positive attendue.").max(1_000_000, "Valeur trop élevée."),
  invoiceIssuerName: z.string().trim().min(1, "Indiquez le nom de l'émetteur.").max(120, "120 caractères maximum."),
  invoiceIssuerDetails: z.string().trim().max(500, "500 caractères maximum."),
})

export const maintenanceSchema = z.object({
  enabled: z.boolean(),
  message: z.string().trim().max(500, "500 caractères maximum."),
})

export const announcementSchema = z
  .object({
    message: z.string().trim().min(1, "Rédigez le message.").max(500, "500 caractères maximum."),
    level: z.enum(["info", "attention", "critique"], { error: "Choisissez un niveau." }),
    startsAt: z.string().optional().or(z.literal("")),
    endsAt: z.string().optional().or(z.literal("")),
  })
  .refine((v) => !v.endsAt || !v.startsAt || new Date(v.endsAt) > new Date(v.startsAt), {
    path: ["endsAt"],
    message: "La fin doit être postérieure au début.",
  })
