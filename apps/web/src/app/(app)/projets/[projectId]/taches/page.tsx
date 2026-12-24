import type { Metadata } from "next"

import { AutomationList } from "@/components/automations/automation-list"
import type { Automation, AutomationRun, AutomationStep } from "@/components/automations/types"
import { formatDateTime } from "@/lib/format"
import { getProject } from "@/lib/projects"
import { redirect } from "next/navigation"
import { canEdit } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Tâches" }

export default async function AutomationsPage({ params }: PageProps<"/projets/[projectId]/taches">) {
  const { projectId } = await params
  const { org, role, project } = await getProject(projectId)
  if (!canEdit(role)) redirect(`/projets/${projectId}/tableaux-de-bord`)
  const supabase = await createClient()
  const [{ data: rows }, { data: runs }, { data: datasets }, { data: recipes }, { data: reports }, { data: agents }, { data: connections }] = await Promise.all([
    supabase.from("automations").select("id, kind, name, frequency, run_day, steps, active").eq("project_id", projectId).eq("organization_id", org.id).order("created_at"),
    supabase.from("automation_runs").select("id, automation_id, trigger, status, log, created_at").eq("project_id", projectId).eq("organization_id", org.id).order("created_at", { ascending: false }).limit(200),
    supabase.from("datasets").select("id, name, source").eq("project_id", projectId).eq("organization_id", org.id).order("created_at"),
    supabase.from("recipes").select("id, name").eq("project_id", projectId).eq("organization_id", org.id).order("name"),
    supabase.from("reports").select("id, name").eq("project_id", projectId).eq("organization_id", org.id).eq("template", false).order("name"),
    supabase.from("agents").select("id, name").eq("organization_id", org.id).order("name"),
    supabase.from("connections").select("id, name, kind").eq("organization_id", org.id).order("name"),
  ])
  const automations: Automation[] = (rows ?? []).map((a) => ({
    ...a,
    kind: a.kind as Automation["kind"],
    frequency: a.frequency as Automation["frequency"],
    steps: (Array.isArray(a.steps) ? a.steps : []) as AutomationStep[],
    runs: (runs ?? [])
      .filter((r) => r.automation_id === a.id)
      .slice(0, 5)
      .map((r) => ({
        id: r.id,
        trigger: r.trigger as AutomationRun["trigger"],
        status: r.status as AutomationRun["status"],
        log: (Array.isArray(r.log) ? r.log : []) as AutomationRun["log"],
        date: formatDateTime(r.created_at),
      })),
  }))

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-8">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Tâches</h2>
        <p className="text-sm text-muted-foreground">Enchaînez des étapes, lancez-les à la main ou programmez-les : chaque passage garde son compte rendu.</p>
      </div>
      <AutomationList
        projectId={projectId}
        automations={automations}
        editable={!project.archived}
        options={{
          datasets: (datasets ?? []).map((d) => ({ id: d.id, name: d.name, live: ["google_sheets", "connection", "public"].includes(d.source) })),
          recipes: recipes ?? [],
          reports: reports ?? [],
          agents: agents ?? [],
          slack: (connections ?? []).filter((c) => c.kind === "slack"),
          databases: (connections ?? []).filter((c) => c.kind === "postgresql" || c.kind === "mysql"),
        }}
      />
    </div>
  )
}
