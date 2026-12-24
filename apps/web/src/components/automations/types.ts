export type AutomationStep =
  | { type: "refresh"; dataset_id: string }
  | { type: "recipe"; dataset_id: string; recipe_id: string }
  | { type: "alerts" }
  | { type: "discoveries"; dataset_id: string }
  | { type: "indicators" }
  | { type: "report"; report_id: string }
  | { type: "question"; dataset_id: string; question: string; agent_id?: string | null; specialist_ids?: string[] }
  | { type: "notify"; to: "equipe" | "moi"; connection_id?: string | null; message: string }
  | { type: "export"; dataset_id: string; connection_id: string; table: string }

export type StepType = AutomationStep["type"]

export const STEP_TYPES: { type: StepType; label: string }[] = [
  { type: "refresh", label: "Actualiser une source" },
  { type: "recipe", label: "Appliquer une recette de corrections" },
  { type: "alerts", label: "Contrôler les alertes" },
  { type: "indicators", label: "Calculer les indicateurs" },
  { type: "discoveries", label: "Chercher des découvertes" },
  { type: "question", label: "Interroger l'assistant" },
  { type: "report", label: "Générer un rapport" },
  { type: "notify", label: "Prévenir l'équipe" },
  { type: "export", label: "Envoyer vers une base de données" },
]

export function stepLabel(type: string) {
  return STEP_TYPES.find((s) => s.type === type)?.label ?? type
}

export type Automation = {
  id: string
  kind: "tache" | "flux"
  name: string
  frequency: "manuel" | "jour" | "semaine" | "mois"
  run_day: number | null
  steps: AutomationStep[]
  active: boolean
  runs: AutomationRun[]
}

export type AutomationRun = {
  id: string
  trigger: "manuel" | "programme"
  status: "en_attente" | "en_cours" | "termine" | "partiel" | "echoue"
  log: { type: string; ok: boolean | null; message: string }[]
  date: string
}

type Option = { id: string; name: string }
export type AutomationOptions = {
  datasets: (Option & { live: boolean })[]
  recipes: Option[]
  reports: Option[]
  agents: Option[]
  slack: Option[]
  databases: Option[]
}

export const WEEKDAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]

export function frequencyText(a: Pick<Automation, "frequency" | "run_day">) {
  if (a.frequency === "jour") return "Chaque jour"
  if (a.frequency === "semaine") return `Chaque ${WEEKDAYS[(a.run_day ?? 1) - 1]}`
  if (a.frequency === "mois") return a.run_day === 31 ? "Le dernier jour du mois" : `Le ${a.run_day === 1 ? "1er" : a.run_day} du mois`
  return "Lancement manuel"
}
