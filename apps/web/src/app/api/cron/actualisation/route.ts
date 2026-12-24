import { type NextRequest, NextResponse } from "next/server"

import { isDue, launchAutomation } from "@/lib/automations"
import { cronAuthorized } from "@/lib/cron"
import { enqueueJob } from "@/lib/jobs"
import type { PlanLimits } from "@/lib/limits"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Tâche planifiée (une fois par jour) :
 *  1. relit les sources connectées dont l'actualisation automatique est activée ;
 *  2. lance les tâches programmées prévues ce jour-là ;
 *  3. contrôle les alertes actives (nouvelle période écoulée, données absentes).
 * Les organisations en lecture seule et les projets archivés sont ignorés.
 *
 * Sécurité : secret partagé CRON_SECRET, comme les autres tâches planifiées.
 */
export const maxDuration = 300

const PAGE = 1000

/** Lit toutes les lignes d'une requête, page par page (l'API en renvoie 1 000 au plus). */
async function all<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []))
    if (!data || data.length < PAGE) return out
  }
}

async function run(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return NextResponse.json({ ok: false, message: "Accès refusé." }, { status: 401 })
  }
  const admin = createAdminClient()
  try {
    const now = new Date().toISOString()
    const [subs, plans, projects, sheets, alerts, pending, automations, started] = await Promise.all([
      all((a, b) =>
        admin
          .from("subscriptions")
          .select("organization_id, plan_code, organizations ( status )")
          .in("status", ["essai", "actif"])
          .gt("current_period_end", now)
          .order("organization_id")
          .range(a, b)
      ),
      all((a, b) => admin.from("plans").select("code, limits").order("code").range(a, b)),
      all((a, b) => admin.from("projects").select("id").eq("archived", false).order("id").range(a, b)),
      all((a, b) =>
        admin
          .from("datasets")
          .select("id, project_id, organization_id, source")
          .in("source", ["google_sheets", "connection", "public"])
          .eq("sheet_auto", true)
          .eq("status", "pret")
          .order("id")
          .range(a, b)
      ),
      all((a, b) =>
        admin.from("alerts").select("project_id, organization_id, indicators ( definition )").eq("active", true).order("id").range(a, b)
      ),
      all((a, b) =>
        admin
          .from("jobs")
          .select("type, payload")
          .in("type", ["sheet_sync", "source_sync", "alert_check"])
          .in("status", ["en_attente", "en_cours"])
          .order("id")
          .range(a, b)
      ),
      all((a, b) =>
        admin.from("automations").select("id, organization_id, project_id, frequency, run_day, steps").eq("active", true).neq("frequency", "manuel").order("id").range(a, b)
      ),
      // Déjà lancées aujourd'hui (la tâche planifiée peut être rejouée par l'hébergeur).
      all((a, b) =>
        admin.from("automation_runs").select("automation_id").eq("trigger", "programme").gte("created_at", `${now.slice(0, 10)}T00:00:00Z`).order("id").range(a, b)
      ),
    ])

    const limits = new Map(plans.map((p) => [p.code, p.limits as PlanLimits | null]))
    const open = new Map(
      subs
        .filter((s) => (s.organizations as unknown as { status: string } | null)?.status !== "suspendu")
        .map((s) => [s.organization_id, limits.get(s.plan_code) ?? {}])
    )
    const live = new Set(projects.map((p) => p.id))
    const queued = new Set(pending.map((j) => `${j.type}:${(j.payload as { dataset_id?: string } | null)?.dataset_id}`))

    const done = new Set(started.map((r) => r.automation_id))
    let launched = 0
    for (const a of automations) {
      const plan = open.get(a.organization_id)
      if (!plan || !live.has(a.project_id) || done.has(a.id) || !isDue(a, new Date(now))) continue
      await launchAutomation(a, "programme", null, plan)
      launched++
    }
    let refreshed = 0
    for (const d of sheets) {
      const type = d.source === "google_sheets" ? "sheet_sync" : "source_sync"
      if (!open.has(d.organization_id) || !live.has(d.project_id) || queued.has(`${type}:${d.id}`)) continue
      await enqueueJob(d.organization_id, type, { dataset_id: d.id, max_rows: open.get(d.organization_id)?.max_rows_per_file ?? null }, null)
      refreshed++
    }
    let checked = 0
    for (const a of alerts) {
      const definition = (a.indicators as unknown as { definition: { dataset_id?: string } } | null)?.definition
      const key = `alert_check:${definition?.dataset_id}`
      if (!definition?.dataset_id || !open.has(a.organization_id) || !live.has(a.project_id) || queued.has(key)) continue
      queued.add(key)
      await enqueueJob(a.organization_id, "alert_check", { dataset_id: definition.dataset_id, project_id: a.project_id }, null)
      checked++
    }
    return NextResponse.json({ ok: true, sources: refreshed, automations: launched, alerts: checked })
  } catch {
    return NextResponse.json({ ok: false, message: "L'actualisation quotidienne a échoué." }, { status: 500 })
  }
}

export const GET = run
export const POST = run
