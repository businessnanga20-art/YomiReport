import "server-only"

import type { ReportItem } from "@/components/analysis/types"
import {
  type DatasetOption,
  type NamedOption,
  REPORT_KINDS,
  type ReportCommentary,
  type ReportConfig,
  type ReportHistoryEntry,
  type ReportKind,
  type ReportPeriod,
  type ReportSummary,
  fileExtension,
} from "@/components/reports/types"
import { requireOrg } from "@/lib/auth"
import { getProject } from "@/lib/projects"
import { createClient } from "@/lib/supabase/server"

const DATE_ROLES = new Set(["date", "date_embauche", "date_sortie"])

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined
}

/** Lecture défensive de `reports.config` (JSON libre en base). */
export function parseConfig(raw: unknown): ReportConfig {
  const c = isRecord(raw) ? raw : {}
  const period = isRecord(c.period) && typeof c.period.column === "string" ? (c.period as ReportPeriod) : null
  const commentary = isRecord(c.commentary)
    ? ({
        summary: str(c.commentary.summary) ?? "",
        strengths: Array.isArray(c.commentary.strengths) ? c.commentary.strengths.join("\n") : (str(c.commentary.strengths) ?? ""),
        attention: Array.isArray(c.commentary.attention) ? c.commentary.attention.join("\n") : (str(c.commentary.attention) ?? ""),
        source: (["ia", "automatique", "utilisateur"] as const).find((s) => s === (c.commentary as Record<string, unknown>).source),
      } satisfies ReportCommentary)
    : null
  const items = Array.isArray(c.items)
    ? (c.items.filter((i) => isRecord(i) && typeof i.id === "string" && isRecord(i.plan)) as unknown as ReportItem[])
    : []
  const history = Array.isArray(c.history)
    ? (c.history.filter((h) => isRecord(h) && typeof h.path === "string") as unknown as ReportHistoryEntry[])
    : []
  return {
    dataset_id: str(c.dataset_id) ?? null,
    period,
    compare_previous: c.compare_previous !== false,
    indicator_ids: Array.isArray(c.indicator_ids) ? c.indicator_ids.filter((i): i is string => typeof i === "string") : [],
    dashboard_id: str(c.dashboard_id) ?? null,
    items,
    subtitle: str(c.subtitle) ?? null,
    commentary,
    include_quality: c.include_quality !== false,
    include_dictionary: c.include_dictionary !== false,
    include_data: c.include_data !== false,
    history,
  }
}

type ReportRow = {
  id: string
  name: string
  type: string
  template: boolean
  config: unknown
  last_file_path: string | null
  generated_at: string | null
  updated_at: string
  project_id: string
}

export function toReportKind(type: string): ReportKind {
  return REPORT_KINDS.find((k) => k === type) ?? "pdf"
}

export function toSummary(row: ReportRow): ReportSummary {
  return {
    id: row.id,
    name: row.name,
    type: toReportKind(row.type),
    template: row.template,
    config: parseConfig(row.config),
    lastFilePath: row.last_file_path,
    generatedAt: row.generated_at,
    updatedAt: row.updated_at,
    projectId: row.project_id,
  }
}

const REPORT_COLUMNS = "id, name, type, template, config, last_file_path, generated_at, updated_at, project_id"

/** Tout ce qu'il faut pour l'onglet Rapports d'un projet (droits de l'utilisateur, RLS). */
export async function loadProjectReports(projectId: string) {
  const ctx = await getProject(projectId)
  const supabase = await createClient()
  const orgId = ctx.org.id
  const editor = ctx.role !== "viewer"

  const [{ data: reports }, { data: datasets }, { data: indicators }, { data: dashboards }] = await Promise.all([
    supabase
      .from("reports")
      .select(REPORT_COLUMNS)
      .eq("project_id", projectId)
      .eq("organization_id", orgId)
      .order("template", { ascending: false })
      .order("updated_at", { ascending: false }),
    editor
      ? supabase
          .from("datasets")
          .select("id, name, status, current_version_id")
          .eq("project_id", projectId)
          .eq("organization_id", orgId)
          .eq("status", "pret")
          .order("created_at", { ascending: true })
      : Promise.resolve({ data: [] as { id: string; name: string; status: string; current_version_id: string | null }[] }),
    editor
      ? supabase.from("indicators").select("id, name").eq("project_id", projectId).eq("organization_id", orgId).order("created_at")
      : Promise.resolve({ data: [] as NamedOption[] }),
    editor
      ? supabase.from("dashboards").select("id, name").eq("project_id", projectId).eq("organization_id", orgId).order("created_at")
      : Promise.resolve({ data: [] as NamedOption[] }),
  ])

  const ready = (datasets ?? []).filter((d) => d.current_version_id)
  const versionIds = ready.map((d) => d.current_version_id as string)
  const { data: cols } = versionIds.length
    ? await supabase
        .from("columns")
        .select("dataset_version_id, name, position, detected_type, semantic_role")
        .in("dataset_version_id", versionIds)
        .eq("organization_id", orgId)
        .order("position")
    : { data: [] as { dataset_version_id: string; name: string; position: number; detected_type: string | null; semantic_role: string | null }[] }

  const datasetOptions: DatasetOption[] = ready.map((d) => ({
    id: d.id,
    name: d.name,
    dateColumns: (cols ?? [])
      .filter((c) => c.dataset_version_id === d.current_version_id && (c.detected_type === "date" || DATE_ROLES.has(c.semantic_role ?? "")))
      .map((c) => c.name),
  }))

  const list = (reports ?? []).map((r) => toSummary(r as ReportRow))

  // Générations en cours (les lecteurs ne voient pas la file de traitements).
  let activeJobs: Record<string, string> = {}
  if (editor && list.length) {
    const { data: jobs } = await supabase
      .from("jobs")
      .select("id, payload, status, created_at")
      .eq("organization_id", orgId)
      .eq("type", "report")
      .in("status", ["en_attente", "en_cours"])
      .order("created_at", { ascending: false })
      .limit(50)
    activeJobs = Object.fromEntries(
      (jobs ?? [])
        .map((j) => [(j.payload as { report_id?: string } | null)?.report_id, j.id] as const)
        .filter((e): e is readonly [string, string] => typeof e[0] === "string")
        .reverse()
    )
  }

  return {
    ...ctx,
    reports: list,
    datasets: datasetOptions,
    indicators: (indicators ?? []) as NamedOption[],
    dashboards: (dashboards ?? []) as NamedOption[],
    activeJobs,
  }
}

export type OrgReport = ReportSummary & { projectName: string }

/** Rapports de toute l'organisation (page globale /rapports). */
export async function listOrgReports() {
  const ctx = await requireOrg()
  const supabase = await createClient()
  const { data } = await supabase
    .from("reports")
    .select(`${REPORT_COLUMNS}, projects ( name, archived )`)
    .eq("organization_id", ctx.org.id)
    .order("generated_at", { ascending: false, nullsFirst: false })
    .order("updated_at", { ascending: false })
    .limit(500)
  const reports: OrgReport[] = (data ?? []).map((r) => {
    const project = (r as unknown as { projects: { name: string } | null }).projects
    return { ...toSummary(r as unknown as ReportRow), projectName: project?.name ?? "Projet" }
  })
  return { ...ctx, reports }
}

/** Nom de fichier lisible pour un téléchargement. */
export function reportFileName(name: string, kind: ReportKind, generatedAt: string | null | undefined): string {
  const base =
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\w\-]+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 80) || "rapport"
  const date = generatedAt ? generatedAt.slice(0, 10) : ""
  return `${base}${date ? `_${date}` : ""}.${fileExtension(kind)}`
}
