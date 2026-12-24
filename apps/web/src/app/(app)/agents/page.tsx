import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader } from "@/components/app-shell/app-shell"
import { PageSkeleton } from "@/components/app-shell/app-shell-skeleton"
import type { AutomationStep } from "@/components/automations/types"
import { requireOrg } from "@/lib/auth"
import { getPlanState } from "@/lib/limits"
import { createClient } from "@/lib/supabase/server"
import { type AgentRow, Knowledge } from "./knowledge"

export const metadata: Metadata = { title: "Agents" }

async function AgentsContent() {
  const { org } = await requireOrg(["org_admin", "analyst"])
  const supabase = await createClient()
  const [{ data: agents }, { data: entries }, { data: projects }, { data: tasks }, plan] = await Promise.all([
    supabase.from("agents").select("id, name, description, instructions, business_context, depth, focus, checks, starters").eq("organization_id", org.id).order("name"),
    supabase.from("context_entries").select("id, project_id, agent_id, kind, title, body").eq("organization_id", org.id).order("title"),
    supabase.from("projects").select("id, name").eq("organization_id", org.id).eq("archived", false).order("name"),
    supabase.from("automations").select("name, project_id, steps").eq("organization_id", org.id).order("name"),
    getPlanState(org.id),
  ])
  // Tâches programmées où chaque agent intervient, comme principal ou en appui.
  const usage: Record<string, { name: string; projectId: string }[]> = {}
  for (const t of tasks ?? []) {
    const ids = new Set((Array.isArray(t.steps) ? (t.steps as AutomationStep[]) : []).flatMap((s) => (s.type === "question" ? [s.agent_id, ...(s.specialist_ids ?? [])] : [])))
    for (const id of ids) if (id) (usage[id] ??= []).push({ name: t.name, projectId: t.project_id })
  }
  return <Knowledge agents={(agents ?? []) as AgentRow[]} usage={usage} entries={entries ?? []} projects={projects ?? []} readOnly={plan.readOnly} />
}

export default function AgentsPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-8">
      <PageHeader title="Agents" description="Des assistants spécialisés qui connaissent votre vocabulaire et vos règles." />
      <Suspense fallback={<PageSkeleton rows={2} />}>
        <AgentsContent />
      </Suspense>
    </div>
  )
}
