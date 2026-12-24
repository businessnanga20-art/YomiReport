/** Libellés du journal d'activité affiché dans l'historique d'un projet. */
const LABELS: Record<string, string> = {
  "alert.created": "Alerte créée",
  "alert.updated": "Alerte modifiée",
  "audit.requested": "Audit relancé",
  "automation.created": "Tâche créée",
  "automation.updated": "Tâche modifiée",
  "columns.roles_confirmed": "Rôles des colonnes confirmés",
  "dataset.imported": "Fichier importé",
  "dataset.kobo_imported": "Formulaire KoboToolbox importé",
  "dataset.kobo_synced": "KoboToolbox synchronisé",
  "dataset.sheet_imported": "Feuille Google Sheets importée",
  "dataset.source_imported": "Source connectée importée",
  "dataset.version_created": "Nouvelle version des données",
  "project.access_changed": "Accès au projet modifié",
  "project.archived": "Projet archivé",
  "project.created": "Projet créé",
  "project.restored": "Projet restauré",
  "project.updated": "Projet modifié",
  "share.created": "Lien de partage créé",
  "share.revoked": "Lien de partage désactivé",
  "story.created": "Récit créé",
  "story.updated": "Récit modifié",
  "transform.requested": "Corrections appliquées",
  "transform.undone": "Correction annulée",
  "version.restored": "Version restaurée",
  "assistant.added_to_dashboard": "Analyse ajoutée à un tableau de bord",
  "assistant.added_to_report": "Analyse ajoutée à un rapport",
}

export function activityLabel(action: string) {
  return LABELS[action] ?? "Modification"
}

export const PERIODS = [
  { value: "7", label: "7 derniers jours" },
  { value: "30", label: "30 derniers jours" },
  { value: "90", label: "90 derniers jours" },
  { value: "tout", label: "Depuis le début" },
]

/** Filtres de l'historique lus dans l'adresse (page et export). */
export function historyFilters(get: (key: string) => string | null | undefined) {
  const period = PERIODS.find((p) => p.value === get("periode"))?.value ?? "30"
  const who = get("personne")
  const person = who && /^[0-9a-f-]{36}$/i.test(who) ? who : null
  return { period, person, since: period === "tout" ? undefined : new Date(Date.now() - Number(period) * 86_400_000).toISOString() }
}
