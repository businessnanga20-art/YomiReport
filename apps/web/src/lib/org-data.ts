import "server-only"

import { createAdminClient } from "@/lib/supabase/admin"
import type { ZipEntry } from "@/lib/zip"

/**
 * Données d'une organisation : export complet (RGPD, portabilité), suppression
 * complète et rétention des fichiers bruts.
 *
 * Les fonctions SQL `retention_expired_raw_files` et `organization_storage_objects`
 * (migration 20261220000400_privacy) ne sont exécutables que par service_role.
 */

// Client sans typage fort : tables parcourues dynamiquement et fonctions SQL
// absentes des types générés.
type LooseQuery = PromiseLike<{ data: unknown; error: { message: string } | null }> & {
  eq(column: string, value: unknown): LooseQuery
  order(column: string, options?: { ascending?: boolean }): LooseQuery
  range(from: number, to: number): LooseQuery
}
type LooseClient = {
  from(table: string): { select(columns: string): LooseQuery }
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>
  storage: {
    from(bucket: string): {
      download(path: string): Promise<{ data: Blob | null; error: { message: string } | null }>
      remove(paths: string[]): Promise<{ data: unknown[] | null; error: { message: string } | null }>
    }
  }
}

export function loose(client: unknown): LooseClient {
  return client as LooseClient
}

/** Tables exportées (métadonnées). Les secrets (jetons de partage, connexions, Kobo, invitations) sont exclus. */
export const EXPORT_TABLES: { table: string; file: string; columns?: string }[] = [
  { table: "projects", file: "projets" },
  { table: "datasets", file: "jeux_de_donnees" },
  { table: "dataset_versions", file: "versions" },
  { table: "columns", file: "colonnes" },
  { table: "audits", file: "audits" },
  { table: "anomalies", file: "anomalies" },
  { table: "custom_rules", file: "regles_personnalisees" },
  { table: "recipes", file: "recettes" },
  { table: "transform_steps", file: "etapes_de_correction" },
  { table: "indicators", file: "indicateurs" },
  { table: "alerts", file: "alertes" },
  { table: "alert_events", file: "alertes_declenchees" },
  { table: "dashboards", file: "tableaux_de_bord" },
  { table: "dashboard_widgets", file: "widgets" },
  { table: "dashboard_versions", file: "versions_tableaux_de_bord" },
  { table: "stories", file: "recits" },
  { table: "comments", file: "commentaires" },
  { table: "automations", file: "taches" },
  { table: "automation_runs", file: "taches_executions" },
  { table: "agents", file: "agents" },
  { table: "context_entries", file: "contexte_metier" },
  { table: "connections", file: "connexions", columns: "id, kind, name, created_by, created_at, updated_at" },
  { table: "reports", file: "rapports" },
  { table: "missions", file: "assistant_questions" },
  { table: "subscriptions", file: "abonnement" },
  { table: "payments", file: "paiements" },
]

const PAGE = 1000
export const MAX_ROWS_PER_TABLE = 200_000
/** Plafond des fichiers (Parquet, rapports, factures) inclus dans une archive. */
export const MAX_EXPORT_FILE_BYTES = 200 * 1024 * 1024

async function fetchAll(client: LooseClient, table: string, orgId: string, columns = "*") {
  const rows: unknown[] = []
  let truncated = false
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client
      .from(table)
      .select(columns)
      .eq("organization_id", orgId)
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw new Error(`Lecture impossible (${table}).`)
    const page = (data as unknown[] | null) ?? []
    rows.push(...page)
    if (page.length < PAGE) break
    if (rows.length >= MAX_ROWS_PER_TABLE) {
      truncated = true
      break
    }
  }
  return { rows, truncated }
}

const encoder = new TextEncoder()
const json = (value: unknown) => encoder.encode(JSON.stringify(value, null, 2))

type ExportFile = { bucket: string; path: string; name: string }

/**
 * Contenu de l'archive d'export, produit au fil de l'eau (un fichier en mémoire
 * à la fois). `client` est le client de l'utilisateur (RLS) : seules les données
 * visibles par l'administrateur de l'organisation sont exportées.
 */
export async function* organizationExportEntries(
  userClient: unknown,
  org: { id: string; name: string; [key: string]: unknown },
  members: unknown[]
): AsyncGenerator<ZipEntry> {
  const client = loose(userClient)
  const now = new Date()
  const notes: string[] = []

  yield { name: "organisation.json", data: json(org), modifiedAt: now }
  yield { name: "membres.json", data: json(members), modifiedAt: now }

  let datasets: { id: string; name: string; current_version_id: string | null }[] = []
  let versions: { id: string; storage_path: string | null }[] = []
  let reports: { id: string; name: string; last_file_path: string | null }[] = []
  let payments: { id: string; invoice_number: string | null; invoice_path: string | null }[] = []

  for (const { table, file, columns } of EXPORT_TABLES) {
    const { rows, truncated } = await fetchAll(client, table, org.id, columns)
    if (truncated) notes.push(`- ${file}.json : limité aux ${MAX_ROWS_PER_TABLE.toLocaleString("fr-FR")} premières lignes.`)
    if (table === "datasets") datasets = rows as typeof datasets
    if (table === "dataset_versions") versions = rows as typeof versions
    if (table === "reports") reports = rows as typeof reports
    if (table === "payments") payments = rows as typeof payments
    yield { name: `metadonnees/${file}.json`, data: json(rows), modifiedAt: now }
  }

  // Fichiers : version courante de chaque jeu de données, derniers rapports, factures.
  const files: ExportFile[] = []
  const versionPath = new Map(versions.map((v) => [v.id, v.storage_path]))
  for (const d of datasets) {
    const path = d.current_version_id ? versionPath.get(d.current_version_id) : null
    if (path) files.push({ bucket: "datasets", path, name: `donnees/${safeName(d.name)}_${d.id.slice(0, 8)}.parquet` })
  }
  for (const r of reports) {
    if (r.last_file_path) {
      const ext = r.last_file_path.split(".").pop() ?? "pdf"
      files.push({ bucket: "reports", path: r.last_file_path, name: `rapports/${safeName(r.name)}_${r.id.slice(0, 8)}.${ext}` })
    }
  }
  for (const p of payments) {
    if (p.invoice_path) files.push({ bucket: "invoices", path: p.invoice_path, name: `factures/${safeName(p.invoice_number ?? p.id)}.pdf` })
  }

  let total = 0
  const skipped: string[] = []
  for (const f of files) {
    if (!f.path.startsWith(`${org.id}/`)) continue
    if (total >= MAX_EXPORT_FILE_BYTES) {
      skipped.push(f.name)
      continue
    }
    const { data, error } = await client.storage.from(f.bucket).download(f.path)
    if (error || !data) {
      notes.push(`- ${f.name} : fichier introuvable dans le stockage, non inclus.`)
      continue
    }
    if (total + data.size > MAX_EXPORT_FILE_BYTES) {
      skipped.push(f.name)
      continue
    }
    total += data.size
    yield { name: f.name, data: new Uint8Array(await data.arrayBuffer()), modifiedAt: now }
  }
  if (skipped.length) {
    notes.push(
      `- ${skipped.length} fichier(s) non inclus : l'archive est limitée à ${Math.round(MAX_EXPORT_FILE_BYTES / 1024 / 1024)} Mo de fichiers. ` +
        "Exportez-les individuellement depuis chaque projet (onglet Données ou Rapports) :",
      ...skipped.map((s) => `    ${s}`)
    )
  }

  yield { name: "LISEZMOI.txt", data: encoder.encode(readme(org.name, now, notes)), modifiedAt: now }
}

function readme(orgName: string, date: Date, notes: string[]) {
  return [
    `Export complet des données de « ${orgName} » — YomiReport`,
    `Date : ${date.toLocaleString("fr-FR", { timeZone: "UTC" })} (UTC)`,
    "",
    "Contenu de l'archive :",
    "- organisation.json : réglages de l'organisation.",
    "- membres.json : membres de l'organisation et leurs rôles.",
    "- metadonnees/*.json : projets, jeux de données, versions, colonnes, audits, anomalies, règles,",
    "  recettes, étapes de correction, indicateurs, tableaux de bord, rapports, questions à l'assistant,",
    "  abonnement et paiements (format JSON, un fichier par table).",
    "- donnees/*.parquet : version courante de chaque jeu de données (format Apache Parquet, lisible",
    "  avec Python/pandas, R/arrow, DuckDB, Power BI ou Excel via un connecteur).",
    "- rapports/ : derniers fichiers générés (PDF, Excel).",
    "- factures/ : factures émises.",
    "",
    "Non inclus pour des raisons de sécurité : liens de partage, invitations en attente et",
    "identifiants de connexion KoboToolbox.",
    ...(notes.length ? ["", "Remarques :", ...notes] : []),
    "",
  ].join("\r\n")
}

export function safeName(name: string) {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w\-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 60)
  return base || "fichier"
}

/** Supprime tous les objets Storage d'une organisation (service_role). Renvoie le nombre de fichiers effacés. */
export async function removeOrganizationStorage(orgId: string): Promise<number> {
  const admin = loose(createAdminClient())
  const { data, error } = await admin.rpc("organization_storage_objects", { org_id: orgId })
  if (error) throw new Error("Impossible de lister les fichiers de l'organisation.")
  const byBucket = new Map<string, string[]>()
  for (const row of (data as { bucket_id: string; object_name: string }[] | null) ?? []) {
    if (!row.object_name.startsWith(`${orgId}/`)) continue
    byBucket.set(row.bucket_id, [...(byBucket.get(row.bucket_id) ?? []), row.object_name])
  }
  let removed = 0
  for (const [bucket, paths] of byBucket) {
    for (let i = 0; i < paths.length; i += 100) {
      const { data: done, error: removeError } = await admin.storage.from(bucket).remove(paths.slice(i, i + 100))
      if (removeError) throw new Error("La suppression des fichiers a échoué. Réessayez dans un instant.")
      removed += done?.length ?? 0
    }
  }
  return removed
}

export type ExpiredRawFile = {
  organization_id: string
  dataset_id: string | null
  object_name: string
  uploaded_at: string
  size_bytes: number
}

/** Fichiers bruts dont la durée de conservation est dépassée (service_role). */
export async function listExpiredRawFiles(limit: number): Promise<ExpiredRawFile[]> {
  const admin = loose(createAdminClient())
  const { data, error } = await admin.rpc("retention_expired_raw_files", { max_files: limit })
  if (error) throw new Error("Lecture des fichiers à purger impossible.")
  return (data as ExpiredRawFile[] | null) ?? []
}
