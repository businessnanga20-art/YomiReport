import "server-only"

import { fetchAll } from "@/lib/admin-data"
import { currentPeriod, type PlanLimits } from "@/lib/limits"
import { createClient } from "@/lib/supabase/server"

export type AdminOrgRow = {
  id: string
  name: string
  slug: string
  country: string
  status: string
  createdAt: string
  planCode: string | null
  planName: string | null
  limits: PlanLimits
  subscriptionStatus: string | null
  periodEnd: string | null
  members: number
  projects: number
  datasets: number
  storageBytes: number
  files: number
  usage: { files: number; rows: number; ai: number; reports: number }
}

function countBy(rows: { organization_id: string | null }[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const r of rows) if (r.organization_id) m.set(r.organization_id, (m.get(r.organization_id) ?? 0) + 1)
  return m
}

/** Organisations avec abonnement, effectifs, volumes et consommation du mois (métadonnées seulement). */
export async function getAdminOrgs(orgId?: string): Promise<AdminOrgRow[]> {
  const supabase = await createClient()
  const period = currentPeriod()
  const orgQuery = supabase.from("organizations").select("id, name, slug, country, status, created_at").order("name")
  const [{ data: orgs }, { data: subs }, { data: plans }, members, projects, datasets, { data: storage }, { data: usage }] =
    await Promise.all([
      orgId ? orgQuery.eq("id", orgId) : orgQuery,
      supabase.from("subscriptions").select("organization_id, plan_code, status, current_period_end"),
      supabase.from("plans").select("code, name, limits"),
      fetchAll((f, t) => supabase.from("memberships").select("organization_id").range(f, t)),
      fetchAll((f, t) => supabase.from("projects").select("organization_id").range(f, t)),
      fetchAll((f, t) => supabase.from("datasets").select("organization_id").range(f, t)),
      supabase.rpc("admin_storage_usage"),
      supabase
        .from("usage_counters")
        .select("organization_id, files_imported, rows_processed, ai_questions, reports_generated")
        .eq("period", period),
    ])

  const memberCount = countBy(members)
  const projectCount = countBy(projects)
  const datasetCount = countBy(datasets)
  const subBy = new Map((subs ?? []).map((s) => [s.organization_id, s]))
  const planBy = new Map((plans ?? []).map((p) => [p.code, p]))
  const storageBy = new Map((storage ?? []).map((s) => [s.organization_id, s]))
  const usageBy = new Map((usage ?? []).map((u) => [u.organization_id, u]))

  return (orgs ?? []).map((o) => {
    const sub = subBy.get(o.id)
    const plan = sub ? planBy.get(sub.plan_code) : undefined
    const st = storageBy.get(o.id)
    const u = usageBy.get(o.id)
    return {
      id: o.id,
      name: o.name,
      slug: o.slug,
      country: o.country,
      status: o.status,
      createdAt: o.created_at,
      planCode: sub?.plan_code ?? null,
      planName: plan?.name ?? null,
      limits: (plan?.limits ?? {}) as PlanLimits,
      subscriptionStatus: sub?.status ?? null,
      periodEnd: sub?.current_period_end ?? null,
      members: memberCount.get(o.id) ?? 0,
      projects: projectCount.get(o.id) ?? 0,
      datasets: datasetCount.get(o.id) ?? 0,
      storageBytes: Number(st?.bytes ?? 0),
      files: Number(st?.files ?? 0),
      usage: {
        files: u?.files_imported ?? 0,
        rows: Number(u?.rows_processed ?? 0),
        ai: u?.ai_questions ?? 0,
        reports: u?.reports_generated ?? 0,
      },
    }
  })
}
