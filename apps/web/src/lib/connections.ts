/** Types de connexions proposés (partagé navigateur / serveur). */

export type ConnectionKind = "postgresql" | "mysql" | "sqlserver" | "airtable" | "hubspot" | "slack"

export const CONNECTION_KINDS: { kind: ConnectionKind; label: string; hint: string; secretLabel: string; database: boolean }[] = [
  {
    kind: "postgresql",
    label: "PostgreSQL (dont Supabase, Neon, Redshift)",
    hint: "Créez de préférence un utilisateur en lecture seule. Avec Supabase, reprenez l'adresse du « Session pooler ».",
    secretLabel: "Mot de passe",
    database: true,
  },
  { kind: "mysql", label: "MySQL ou MariaDB", hint: "La base doit accepter les connexions chiffrées (SSL) venant d'internet.", secretLabel: "Mot de passe", database: true },
  { kind: "sqlserver", label: "SQL Server (dont Azure SQL)", hint: "Utilisez un compte SQL en lecture seule.", secretLabel: "Mot de passe", database: true },
  {
    kind: "airtable",
    label: "Airtable",
    hint: "Dans Airtable : Developer hub → Personal access tokens, avec les droits data.records:read et schema.bases:read.",
    secretLabel: "Jeton d'accès personnel",
    database: false,
  },
  {
    kind: "hubspot",
    label: "HubSpot",
    hint: "Dans HubSpot : Paramètres → Intégrations → Applications privées, avec les droits de lecture du CRM.",
    secretLabel: "Jeton de l'application privée",
    database: false,
  },
  {
    kind: "slack",
    label: "Slack (envoi de messages)",
    hint: "Dans Slack : créez un « Incoming Webhook » pour le canal voulu. Un message de test y sera envoyé.",
    secretLabel: "Adresse du webhook",
    database: false,
  },
]

export const DEFAULT_PORTS: Partial<Record<ConnectionKind, number>> = { postgresql: 5432, mysql: 3306, sqlserver: 1433 }

export function connectionLabel(kind: string) {
  return CONNECTION_KINDS.find((k) => k.kind === kind)?.label ?? kind
}

export type ConnectionConfig = { host?: string; port?: number | null; database?: string; user?: string; allow_self_signed?: boolean }
export type ConnectionOption = { id: string; name: string; kind: ConnectionKind }
export type SourceTable = { schema: string; table: string; label: string }
