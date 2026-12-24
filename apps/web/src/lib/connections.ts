/** Catalogue des connecteurs (partagé navigateur / serveur). Miroir de services/engine/app/sources. */

export const KIND_VALUES = [
  "postgresql", "mysql", "sqlserver", "airtable", "hubspot", "slack",
  "google_analytics", "search_console", "google_ads", "meta_ads", "tableau", "powerbi",
  "google_drive", "dropbox", "onedrive", "sharepoint", "bigquery", "snowflake", "databricks",
  "salesforce", "stripe",
] as const // prettier-ignore

export type ConnectionKind = (typeof KIND_VALUES)[number]
export type ConfigKey = "host" | "port" | "database" | "user" | "account" | "client_id" | "project" | "role" | "site" | "warehouse"

type ConfigField = { key: ConfigKey; label: string; placeholder?: string; optional?: boolean }

export type Connector = {
  id: string
  /** Type technique ; absent quand la source s'ajoute directement dans un projet. */
  kind?: ConnectionKind
  label: string
  category: string
  description: string
  /** Pastille du catalogue : initiales et couleur. */
  mark: string
  color: string
  fields: ConfigField[]
  secretLabel: string
  /** Secret sur plusieurs lignes (fichier de clé). */
  secretFile?: boolean
  /** Marche à suivre chez le fournisseur. */
  steps: string[]
}

export const CONNECTOR_CATEGORIES = ["Fichiers et tableurs", "Bases et entrepôts de données", "Marketing et audience", "Clients et ventes", "Décisionnel", "Collecte et messagerie"]

const DB_FIELDS = (port: string): ConfigField[] => [
  { key: "host", label: "Hôte", placeholder: "base.exemple.com" },
  { key: "port", label: "Port", placeholder: port, optional: true },
  { key: "database", label: "Base de données" },
  { key: "user", label: "Utilisateur" },
]
const PASSWORD = "Mot de passe"
const READ_ONLY = "Créez un utilisateur en lecture seule pour YomiReport."
const googleSteps = (api: string, share: string) => [
  `Dans Google Cloud, créez un projet et activez « ${api} ».`,
  "Dans « IAM et administration → Comptes de service », créez un compte de service, puis une clé au format JSON.",
  share,
  "Ouvrez le fichier JSON téléchargé et collez tout son contenu ci-dessous.",
]
const GOOGLE_SECRET = "Contenu du fichier de clé JSON"
const MICROSOFT_FIELDS: ConfigField[] = [
  { key: "account", label: "ID de l'annuaire (locataire)", placeholder: "00000000-0000-0000-0000-000000000000" },
  { key: "client_id", label: "ID de l'application (client)", placeholder: "00000000-0000-0000-0000-000000000000" },
]
const microsoftSteps = (access: string) => [
  "Dans Microsoft Entra (entra.microsoft.com), ouvrez « Inscriptions d'applications » et créez une application.",
  access,
  "Dans « Certificats et secrets », créez un secret client et copiez sa valeur.",
]

export const CONNECTORS: Connector[] = [
  // Fichiers et tableurs
  { id: "google_sheets", label: "Google Sheets", category: "Fichiers et tableurs", description: "Une feuille partagée par lien, actualisée chaque jour.", mark: "GS", color: "#188038", fields: [], secretLabel: "", steps: ["Ouvrez un projet, puis choisissez « Google Sheets » et collez le lien de la feuille."] },
  {
    id: "google_drive", kind: "google_drive", label: "Google Drive", category: "Fichiers et tableurs", description: "Fichiers Excel, CSV et Google Sheets d'un dossier partagé.", mark: "GD", color: "#1a73e8", fields: [], secretLabel: GOOGLE_SECRET, secretFile: true,
    steps: googleSteps("Google Drive API", "Dans Google Drive, partagez le dossier voulu, en lecture, avec l'adresse e-mail du compte de service."),
  },
  {
    id: "dropbox", kind: "dropbox", label: "Dropbox", category: "Fichiers et tableurs", description: "Un fichier Excel ou CSV partagé par lien.", mark: "DB", color: "#0061ff", fields: [], secretLabel: "Lien de partage du fichier",
    steps: ["Dans Dropbox, ouvrez le menu du fichier et choisissez « Partager → Copier le lien ».", "Réglez l'accès sur « Toute personne disposant du lien », en lecture."],
  },
  {
    id: "onedrive", kind: "onedrive", label: "OneDrive", category: "Fichiers et tableurs", description: "Fichiers Excel et CSV d'un OneDrive professionnel.", mark: "OD", color: "#0364b8", fields: [...MICROSOFT_FIELDS, { key: "user", label: "Adresse professionnelle du propriétaire", placeholder: "prenom.nom@entreprise.com" }], secretLabel: "Secret client",
    steps: [...microsoftSteps("Dans « API autorisées », ajoutez Microsoft Graph → autorisations d'application → Files.Read.All, puis accordez le consentement de l'administrateur."), "Les comptes OneDrive personnels ne sont pas pris en charge."],
  },
  {
    id: "sharepoint", kind: "sharepoint", label: "SharePoint", category: "Fichiers et tableurs", description: "Fichiers Excel et CSV des bibliothèques d'un site.", mark: "SP", color: "#03787c", fields: [...MICROSOFT_FIELDS, { key: "site", label: "Adresse du site", placeholder: "https://entreprise.sharepoint.com/sites/Finance" }], secretLabel: "Secret client",
    steps: microsoftSteps("Dans « API autorisées », ajoutez Microsoft Graph → autorisations d'application → Sites.Read.All, puis accordez le consentement de l'administrateur."),
  },
  { id: "airtable", kind: "airtable", label: "Airtable", category: "Fichiers et tableurs", description: "Les tables de vos bases Airtable.", mark: "AT", color: "#b7791f", fields: [], secretLabel: "Jeton d'accès personnel", steps: ["Dans Airtable, ouvrez « Developer hub → Personal access tokens ».", "Créez un jeton avec les droits data.records:read et schema.bases:read, puis choisissez les bases concernées."] },

  // Bases et entrepôts
  { id: "postgresql", kind: "postgresql", label: "PostgreSQL", category: "Bases et entrepôts de données", description: "Toute base PostgreSQL accessible sur internet.", mark: "PG", color: "#336791", fields: DB_FIELDS("5432"), secretLabel: PASSWORD, steps: [READ_ONLY, "La base doit accepter les connexions chiffrées (SSL) venant d'internet."] },
  { id: "supabase", kind: "postgresql", label: "Supabase", category: "Bases et entrepôts de données", description: "Les tables de votre projet Supabase.", mark: "SB", color: "#24845b", fields: DB_FIELDS("5432"), secretLabel: "Mot de passe de la base", steps: ["Dans Supabase, cliquez sur « Connect » et choisissez « Session pooler ».", "Reprenez l'hôte, le port, la base (postgres) et l'utilisateur affichés."] },
  { id: "mysql", kind: "mysql", label: "MySQL", category: "Bases et entrepôts de données", description: "Bases MySQL et MariaDB.", mark: "MY", color: "#00618a", fields: DB_FIELDS("3306"), secretLabel: PASSWORD, steps: [READ_ONLY, "La base doit accepter les connexions chiffrées (SSL) venant d'internet."] },
  { id: "sqlserver", kind: "sqlserver", label: "Microsoft SQL Server", category: "Bases et entrepôts de données", description: "SQL Server et Azure SQL.", mark: "MS", color: "#a91d22", fields: DB_FIELDS("1433"), secretLabel: PASSWORD, steps: ["Créez un compte SQL en lecture seule pour YomiReport.", "Avec Azure SQL, autorisez les connexions venant d'internet dans le pare-feu."] },
  { id: "redshift", kind: "postgresql", label: "Amazon Redshift", category: "Bases et entrepôts de données", description: "Les tables de votre entrepôt Redshift.", mark: "RS", color: "#8c4fff", fields: DB_FIELDS("5439"), secretLabel: PASSWORD, steps: [READ_ONLY, "Rendez le cluster accessible publiquement et autorisez le port 5439.", "Indiquez bien le port, en général 5439."] },
  {
    id: "bigquery", kind: "bigquery", label: "Google BigQuery", category: "Bases et entrepôts de données", description: "Tables et vues de vos ensembles de données.", mark: "BQ", color: "#4386fa", fields: [{ key: "project", label: "Identifiant du projet", placeholder: "Celui de la clé par défaut", optional: true }], secretLabel: GOOGLE_SECRET, secretFile: true,
    steps: googleSteps("BigQuery API", "Donnez au compte de service les rôles « Lecteur de données BigQuery » et « Utilisateur de tâches BigQuery »."),
  },
  {
    id: "snowflake", kind: "snowflake", label: "Snowflake", category: "Bases et entrepôts de données", description: "Les tables de votre entrepôt Snowflake.", mark: "SF", color: "#1b87b3",
    fields: [{ key: "account", label: "Identifiant de compte", placeholder: "MONORG-MONCOMPTE" }, { key: "warehouse", label: "Entrepôt (warehouse)" }, { key: "database", label: "Base de données" }, { key: "role", label: "Rôle", optional: true }],
    secretLabel: "Jeton d'accès programmatique",
    steps: ["Dans Snowflake, ouvrez votre profil → « Authentification » → « Jetons d'accès programmatiques » et créez un jeton limité à un rôle en lecture seule.", "Snowflake exige une règle réseau (network policy) sur l'utilisateur pour accepter le jeton."],
  },
  {
    id: "databricks", kind: "databricks", label: "Databricks", category: "Bases et entrepôts de données", description: "Les tables de votre catalogue Unity Catalog.", mark: "DX", color: "#d9381e",
    fields: [{ key: "host", label: "Adresse de l'espace", placeholder: "dbc-1234.cloud.databricks.com" }, { key: "warehouse", label: "Chemin HTTP de l'entrepôt SQL", placeholder: "/sql/1.0/warehouses/abc123" }, { key: "database", label: "Catalogue", placeholder: "main" }],
    secretLabel: "Jeton d'accès personnel",
    steps: ["Dans « SQL Warehouses → votre entrepôt → Connection details », copiez l'adresse et le chemin HTTP.", "Dans « Settings → Developer », créez un jeton d'accès personnel."],
  },

  // Marketing et audience
  {
    id: "google_analytics", kind: "google_analytics", label: "Google Analytics", category: "Marketing et audience", description: "Trafic, canaux, pages, pays et événements sur 12 mois.", mark: "GA", color: "#c2570c", fields: [], secretLabel: GOOGLE_SECRET, secretFile: true,
    steps: googleSteps("Google Analytics Data API » et « Google Analytics Admin API", "Dans Google Analytics, ajoutez l'adresse e-mail du compte de service comme « Lecteur » de la propriété."),
  },
  {
    id: "search_console", kind: "search_console", label: "Google Search Console", category: "Marketing et audience", description: "Requêtes, pages, clics et positions sur 16 mois.", mark: "SC", color: "#458cf5", fields: [], secretLabel: GOOGLE_SECRET, secretFile: true,
    steps: googleSteps("Google Search Console API", "Dans Search Console, ajoutez l'adresse e-mail du compte de service comme utilisateur du site."),
  },
  {
    id: "google_ads", kind: "google_ads", label: "Google Ads", category: "Marketing et audience", description: "Campagnes, mots-clés, termes de recherche et coûts sur 12 mois.", mark: "AD", color: "#2f6fde", fields: [], secretLabel: GOOGLE_SECRET, secretFile: true,
    steps: [...googleSteps("Google Ads API", "Dans Google Ads, « Administration → Accès et sécurité », ajoutez l'adresse e-mail du compte de service."), "Demandez l'accès « Explorer » sur la page de l'API Google Ads de votre projet Google Cloud : sans lui, seuls les comptes de test sont lisibles."],
  },
  {
    id: "meta_ads", kind: "meta_ads", label: "Meta Ads", category: "Marketing et audience", description: "Publicités Facebook et Instagram : dépenses, clics, achats.", mark: "ME", color: "#0866ff", fields: [], secretLabel: "Jeton de l'utilisateur système",
    steps: ["Dans Meta Business, ouvrez « Paramètres → Utilisateurs système » et créez un utilisateur système.", "Attribuez-lui les comptes publicitaires voulus, en consultation.", "Générez un jeton avec le droit ads_read."],
  },

  // Clients et ventes
  { id: "hubspot", kind: "hubspot", label: "HubSpot", category: "Clients et ventes", description: "Contacts, entreprises, transactions, tickets et produits.", mark: "HS", color: "#d6492a", fields: [], secretLabel: "Jeton de l'application privée", steps: ["Dans HubSpot, ouvrez « Paramètres → Intégrations → Applications privées ».", "Créez une application avec les droits de lecture du CRM et copiez son jeton."] },
  {
    id: "salesforce", kind: "salesforce", label: "Salesforce", category: "Clients et ventes", description: "Comptes, opportunités, pistes, requêtes et objets personnalisés.", mark: "SA", color: "#0b7fc2",
    fields: [{ key: "host", label: "Adresse « Mon domaine »", placeholder: "entreprise.my.salesforce.com" }, { key: "client_id", label: "Clé client (Consumer Key)" }],
    secretLabel: "Secret client (Consumer Secret)",
    steps: ["Dans Salesforce, « Configuration → Gestionnaire d'applications clientes externes », créez une application avec OAuth et le droit « api ».", "Activez le flux « Client Credentials » et choisissez l'utilisateur d'exécution, en lecture seule.", "Copiez la clé et le secret client."],
  },
  { id: "stripe", kind: "stripe", label: "Stripe", category: "Clients et ventes", description: "Paiements, clients, abonnements, factures et remboursements.", mark: "ST", color: "#635bff", fields: [], secretLabel: "Clé restreinte (rk_…)", steps: ["Dans Stripe, ouvrez « Développeurs → Clés API » et créez une clé restreinte.", "Donnez-lui le droit « Lecture » sur les éléments voulus, et rien en écriture."] },

  // Décisionnel
  {
    id: "tableau", kind: "tableau", label: "Tableau", category: "Décisionnel", description: "Les données des vues de Tableau Cloud.", mark: "TB", color: "#3b5c8f",
    fields: [{ key: "host", label: "Adresse de Tableau Cloud", placeholder: "prod-uk-a.online.tableau.com" }, { key: "site", label: "Nom du site", placeholder: "monentreprise" }, { key: "user", label: "Nom du jeton" }],
    secretLabel: "Secret du jeton",
    steps: ["Dans Tableau Cloud, ouvrez « Mon compte → Jetons d'accès personnels » et créez un jeton.", "Le nom du site est dans l'adresse, juste après /site/."],
  },
  {
    id: "powerbi", kind: "powerbi", label: "Power BI", category: "Décisionnel", description: "Les tables de vos modèles sémantiques.", mark: "BI", color: "#a47b00", fields: MICROSOFT_FIELDS, secretLabel: "Secret client",
    steps: [...microsoftSteps("Dans le portail d'administration Power BI, autorisez les principaux de service et l'API « Execute Queries »."), "Ajoutez l'application comme membre de l'espace de travail concerné. Les modèles avec sécurité par ligne ne sont pas lisibles."],
  },

  // Collecte et messagerie
  { id: "kobo", label: "KoboToolbox", category: "Collecte et messagerie", description: "Vos formulaires d'enquête et leurs réponses.", mark: "KB", color: "#2095a2", fields: [], secretLabel: "", steps: ["Ouvrez un projet, puis choisissez « KoboToolbox »."] },
  { id: "slack", kind: "slack", label: "Slack", category: "Collecte et messagerie", description: "Reçoit les messages de vos tâches programmées.", mark: "SL", color: "#611f69", fields: [], secretLabel: "Adresse du webhook", steps: ["Dans Slack, créez un « Incoming Webhook » pour le canal voulu.", "Un message de test y sera envoyé."] },
] // prettier-ignore

export const isDatabase = (kind: string) => ["postgresql", "mysql", "sqlserver"].includes(kind)

export function connectorFor(kind: string, preset?: string) {
  return CONNECTORS.find((c) => c.kind === kind && c.id === preset) ?? CONNECTORS.find((c) => c.kind === kind)
}

export type ConnectionConfig = Partial<Record<Exclude<ConfigKey, "port">, string>> & { port?: number | null; allow_self_signed?: boolean; preset?: string }
export type ConnectionOption = { id: string; name: string; kind: ConnectionKind }
export type SourceTable = { schema: string; table: string; label: string }
