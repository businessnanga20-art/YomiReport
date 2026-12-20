/** Libellés et ordres partagés (audit, corrections, historique) — utilisable côté navigateur. */

export type Severity = "bloquante" | "importante" | "mineure"
export type AnomalyStatus = "ouverte" | "corrigee" | "ignoree"

export const SEVERITIES: Severity[] = ["bloquante", "importante", "mineure"]

export const SEVERITY_LABELS: Record<Severity, string> = {
  bloquante: "Bloquante",
  importante: "Importante",
  mineure: "Mineure",
}

export const SEVERITY_HINTS: Record<Severity, string> = {
  bloquante: "Empêche une analyse juste",
  importante: "Fausse les résultats",
  mineure: "Cosmétique",
}

export const SEVERITY_BADGE: Record<Severity, "blocking" | "major" | "minor"> = {
  bloquante: "blocking",
  importante: "major",
  mineure: "minor",
}

export const STATUS_LABELS: Record<AnomalyStatus, string> = {
  ouverte: "À traiter",
  corrigee: "Corrigée",
  ignoree: "Ignorée",
}

/** Familles du catalogue (miroir de services/engine/app/audit/models.py). */
export const FAMILY_LABELS: Record<string, string> = {
  structure: "Structure",
  types: "Types de données",
  manquants: "Valeurs manquantes",
  doublons: "Doublons",
  incoherences: "Incohérences d'écriture",
  aberrantes: "Valeurs aberrantes",
  formats: "Formats invalides",
  logique: "Règles logiques",
  relations: "Liens entre tables",
  unites: "Unités et monnaies",
  personnelles: "Données personnelles et sensibles",
}

export const FAMILY_ORDER = Object.keys(FAMILY_LABELS)

export function familyLabel(family: string): string {
  return FAMILY_LABELS[family] ?? family
}

/** Dimensions du score de qualité (section 5.5). */
export const DIMENSIONS: { key: string; label: string; hint: string }[] = [
  { key: "completude", label: "Complétude", hint: "Part des cellules renseignées" },
  { key: "validite", label: "Validité", hint: "Types et formats respectés" },
  { key: "unicite", label: "Unicité", hint: "Absence de doublons" },
  { key: "coherence", label: "Cohérence", hint: "Écritures et règles logiques" },
  { key: "exactitude", label: "Exactitude plausible", hint: "Absence de valeurs aberrantes" },
  { key: "conformite", label: "Conformité structurelle", hint: "Structure exploitable du tableau" },
]

/** Ordre du plan de correction (section 6.1). */
export const PLAN_PHASES: { key: number; label: string; hint: string; families: string[] }[] = [
  { key: 1, label: "Structure", hint: "En-têtes, lignes et colonnes parasites", families: ["structure"] },
  { key: 2, label: "Types", hint: "Nombres, dates, booléens", families: ["types"] },
  { key: 3, label: "Valeurs manquantes", hint: "Faux vides et codes de non-réponse", families: ["manquants"] },
  {
    key: 4,
    label: "Écriture et normalisation",
    hint: "Espaces, casse, variantes, formats, unités",
    families: ["incoherences", "formats", "unites"],
  },
  { key: 5, label: "Doublons", hint: "Lignes et identifiants en double", families: ["doublons"] },
  {
    key: 6,
    label: "Valeurs aberrantes et règles logiques",
    hint: "Valeurs impossibles, incohérences entre colonnes",
    families: ["aberrantes", "logique", "relations"],
  },
  { key: 7, label: "Données personnelles", hint: "Masquage, pseudonymisation, suppression", families: ["personnelles"] },
]

export function phaseOf(family: string): number {
  return PLAN_PHASES.find((p) => p.families.includes(family))?.key ?? 6
}

/** Rôles sémantiques (miroir de services/engine/app/profiling/roles.py, ROLES). */
export const SEMANTIC_ROLES: { value: string; label: string }[] = [
  { value: "identifiant", label: "Identifiant" },
  { value: "date", label: "Date" },
  { value: "montant", label: "Montant" },
  { value: "quantite", label: "Quantité" },
  { value: "prix_unitaire", label: "Prix unitaire" },
  { value: "pourcentage", label: "Pourcentage" },
  { value: "categorie", label: "Catégorie" },
  { value: "region", label: "Région" },
  { value: "ville", label: "Ville" },
  { value: "pays", label: "Pays" },
  { value: "sexe", label: "Sexe" },
  { value: "age", label: "Âge" },
  { value: "date_naissance", label: "Date de naissance" },
  { value: "telephone", label: "Téléphone" },
  { value: "email", label: "E-mail" },
  { value: "nom_personne", label: "Nom de personne" },
  { value: "produit", label: "Produit" },
  { value: "client", label: "Client" },
  { value: "fournisseur", label: "Fournisseur" },
  { value: "employe", label: "Employé" },
  { value: "departement", label: "Département / service" },
  { value: "poste", label: "Poste / fonction" },
  { value: "salaire", label: "Salaire" },
  { value: "date_embauche", label: "Date d'embauche" },
  { value: "date_sortie", label: "Date de sortie" },
  { value: "statut", label: "Statut" },
  { value: "cible", label: "Cible (objectif)" },
  { value: "realise", label: "Réalisé" },
  { value: "latitude", label: "Latitude" },
  { value: "longitude", label: "Longitude" },
  { value: "texte_libre", label: "Texte libre" },
  { value: "autre", label: "Autre" },
]

export const ROLE_VALUES = SEMANTIC_ROLES.map((r) => r.value) as [string, ...string[]]

export function roleLabel(role: string | null | undefined): string {
  if (!role) return "Non défini"
  return SEMANTIC_ROLES.find((r) => r.value === role)?.label ?? role
}

export const TYPE_LABELS: Record<string, string> = {
  texte: "Texte",
  entier: "Entier",
  decimal: "Décimal",
  date: "Date",
  booleen: "Oui/Non",
  mixte: "Mixte",
  vide: "Vide",
}

export function typeLabel(type: string | null | undefined): string {
  return (type && TYPE_LABELS[type]) || type || "—"
}

/** Étape de correction telle que l'exécute le moteur. */
export type Step = { op: string; params: Record<string, unknown> }

/** Étape suggérée par l'audit (avec l'effet attendu rédigé par le moteur). */
export type SuggestedStep = Step & { effect?: string }

export type OperationInfo = {
  op: string
  family: string
  label: string
  safe: boolean
  params_schema: JsonSchema
}

export type JsonSchema = {
  type?: string | string[]
  title?: string
  description?: string
  enum?: unknown[]
  default?: unknown
  items?: JsonSchema
  properties?: Record<string, JsonSchema>
  required?: string[]
  anyOf?: JsonSchema[]
  $ref?: string
  $defs?: Record<string, JsonSchema>
  minimum?: number
  maximum?: number
  minLength?: number
  maxLength?: number
  additionalProperties?: boolean | JsonSchema
}

export const OPERATION_FAMILY_LABELS: Record<string, string> = {
  structure: "Structure",
  types: "Types",
  missing: "Valeurs manquantes",
  text: "Écriture",
  duplicates: "Doublons",
  rules: "Aberrants et règles",
  formats: "Formats",
  units: "Unités et monnaies",
  personal: "Données personnelles",
  compute: "Calcul",
}

export type PreviewResult = {
  before: Record<string, unknown>[]
  after: Record<string, unknown>[]
  rows_affected: number
  cells_changed: number
  columns: string[]
  before_columns: string[]
  changed_columns: string[]
  row_positions: number[]
  kind: "update" | "remove" | "reshape" | "rename"
  warnings: string[]
  note: string | null
  description: string
  step: Step
}

export type TransformJobResult = {
  version_id: string
  applied: { index: number; op: string; description: string; rows_affected?: number; cells_changed?: number; warnings?: string[]; note?: string | null }[]
  failed: { index: number; op: string | null; reason: string }[]
  rows?: number
  audit_job_id?: string
}

/** Retire les clés techniques avant envoi au moteur. */
export function cleanStep(step: { op: string; params?: Record<string, unknown> | null }): Step {
  const params: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(step.params ?? {})) {
    if (!k.startsWith("_")) params[k] = v
  }
  return { op: step.op, params }
}

/** Valeur courte et lisible pour un aperçu de cellule. */
export function cellText(value: unknown): string {
  if (value === null || value === undefined || value === "") return "∅"
  if (typeof value === "boolean") return value ? "Oui" : "Non"
  if (typeof value === "number") return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 6 }).format(value)
  if (typeof value === "object") return JSON.stringify(value)
  return String(value)
}
