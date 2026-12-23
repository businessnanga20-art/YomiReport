/**
 * Formules affichées sur les pages publiques (cahier des charges, section 11.1).
 *
 * `PUBLIC_PLANS` est le repli statique, rendu dans la coquille prérendue des pages.
 * Les valeurs configurées dans /admin (table `plans`, via `getPublicPlans()`) le
 * remplacent ensuite en streaming : voir `live-plans.tsx`.
 */

export type PublicPlan = {
  code: string
  name: string
  tagline: string
  /** Prix mensuel en unités de la monnaie ; `null` = prix non encore publié. */
  price: number | null
  currency: string
  featured?: boolean
  limits: {
    duration: string
    users: number
    filesPerMonth: number
    maxRowsPerFile: number
    aiQuestionsPerMonth: number
    storage: string
    kobo: boolean
    scriptExport: boolean
    customLogo: boolean
  }
}

export const PUBLIC_PLANS: PublicPlan[] = [
  {
    code: "gratuit",
    name: "Gratuit",
    tagline: "Essai complet de 14 jours",
    price: 0,
    currency: "USD",
    limits: {
      duration: "14 jours",
      users: 1,
      filesPerMonth: 5,
      maxRowsPerFile: 10_000,
      aiQuestionsPerMonth: 20,
      storage: "200 Mo",
      kobo: false,
      scriptExport: false,
      customLogo: false,
    },
  },
  {
    code: "pro",
    name: "Pro",
    tagline: "Pour les analystes et les petites équipes",
    price: 10,
    currency: "USD",
    featured: true,
    limits: {
      duration: "Mensuel",
      users: 3,
      filesPerMonth: 50,
      maxRowsPerFile: 200_000,
      aiQuestionsPerMonth: 300,
      storage: "5 Go",
      kobo: true,
      scriptExport: true,
      customLogo: true,
    },
  },
  {
    code: "equipe",
    name: "Équipe",
    tagline: "Pour les organisations et les services",
    price: 15,
    currency: "USD",
    limits: {
      duration: "Mensuel",
      users: 10,
      filesPerMonth: 200,
      maxRowsPerFile: 500_000,
      aiQuestionsPerMonth: 1_500,
      storage: "25 Go",
      kobo: true,
      scriptExport: true,
      customLogo: true,
    },
  },
]

/** Nombre formaté à la française : 10 000, 1 500. */
export function formatPlanNumber(value: number): string {
  return new Intl.NumberFormat("fr-FR").format(value).replace(/ | /g, " ")
}

/** Symbole affiché après un prix : « 10 $ », « 90 000 GNF ». */
export function currencySymbol(currency: string): string {
  return currency === "USD" ? "$" : currency === "EUR" ? "€" : currency
}

/** Points forts listés sur les cartes de formule. */
export function planHighlights(plan: PublicPlan): string[] {
  const l = plan.limits
  const items = [
    `${l.users} utilisateur${l.users > 1 ? "s" : ""}`,
    `${formatPlanNumber(l.filesPerMonth)} fichiers importés par mois`,
    `${formatPlanNumber(l.maxRowsPerFile)} lignes par fichier`,
    `${formatPlanNumber(l.aiQuestionsPerMonth)} questions à l'assistant par mois`,
    `${l.storage} de stockage`,
    "Audit, corrections, indicateurs et rapports",
  ]
  if (l.kobo) items.push("Connexion KoboToolbox")
  if (l.scriptExport) items.push("Export du script Python et R")
  if (l.customLogo) items.push("Votre logo sur les rapports")
  return items
}
