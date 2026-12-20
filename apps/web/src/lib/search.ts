"use server"

import { getAppContext } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

export type SearchKind = "project" | "dataset" | "dashboard" | "report"

export type SearchResult = {
  kind: SearchKind
  id: string
  title: string
  subtitle: string | null
  href: string
}

const PER_KIND = 6

/** Échappe les jokers de ILIKE (%, _ et \). */
function pattern(q: string) {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
}

/**
 * Recherche globale (Ctrl+K) dans l'organisation courante : projets, jeux de
 * données, tableaux de bord et rapports. Client de l'utilisateur : la RLS
 * limite les résultats à son organisation et à ses droits.
 */
export async function searchOrganization(query: string): Promise<SearchResult[]> {
  const q = typeof query === "string" ? query.trim().slice(0, 100) : ""
  if (q.length < 2) return []
  const ctx = await getAppContext()
  if (!ctx?.org || !ctx.role) return []
  const orgId = ctx.org.id
  const like = pattern(q)
  const supabase = await createClient()
  const canSeeData = ctx.role !== "viewer"

  const [projects, datasets, dashboards, reports] = await Promise.all([
    supabase
      .from("projects")
      .select("id, name, archived")
      .eq("organization_id", orgId)
      .ilike("name", like)
      .order("updated_at", { ascending: false })
      .limit(PER_KIND),
    canSeeData
      ? supabase
          .from("datasets")
          .select("id, name, project_id, projects ( name )")
          .eq("organization_id", orgId)
          .ilike("name", like)
          .order("updated_at", { ascending: false })
          .limit(PER_KIND)
      : Promise.resolve({ data: [] }),
    supabase
      .from("dashboards")
      .select("id, name, project_id, projects ( name )")
      .eq("organization_id", orgId)
      .ilike("name", like)
      .order("updated_at", { ascending: false })
      .limit(PER_KIND),
    supabase
      .from("reports")
      .select("id, name, project_id, projects ( name )")
      .eq("organization_id", orgId)
      .ilike("name", like)
      .order("updated_at", { ascending: false })
      .limit(PER_KIND),
  ])

  const projectName = (row: { projects?: unknown }) =>
    (row.projects as { name?: string } | null)?.name ?? null

  const results: SearchResult[] = []
  for (const p of projects.data ?? []) {
    results.push({
      kind: "project",
      id: p.id,
      title: p.name,
      subtitle: p.archived ? "Projet archivé" : null,
      href: `/projets/${p.id}`,
    })
  }
  for (const d of (datasets.data ?? []) as { id: string; name: string; project_id: string; projects?: unknown }[]) {
    results.push({
      kind: "dataset",
      id: d.id,
      title: d.name,
      subtitle: projectName(d),
      href: `/projets/${d.project_id}/donnees/${d.id}`,
    })
  }
  for (const d of dashboards.data ?? []) {
    results.push({
      kind: "dashboard",
      id: d.id,
      title: d.name,
      subtitle: projectName(d),
      href: `/projets/${d.project_id}/tableaux-de-bord/${d.id}`,
    })
  }
  for (const r of reports.data ?? []) {
    results.push({
      kind: "report",
      id: r.id,
      title: r.name,
      subtitle: projectName(r),
      href: `/projets/${r.project_id}/rapports#rapport-${r.id}`,
    })
  }
  return results
}
