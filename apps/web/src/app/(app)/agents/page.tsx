import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader } from "@/components/app-shell/app-shell"
import { PageSkeleton } from "@/components/app-shell/app-shell-skeleton"
import { requireOrg } from "@/lib/auth"
import { getPlanState } from "@/lib/limits"
import { createClient } from "@/lib/supabase/server"
import { Knowledge } from "./knowledge"

export const metadata: Metadata = { title: "Agents" }

async function AgentsContent() {
  const { org } = await requireOrg(["org_admin", "analyst"])
  const supabase = await createClient()
  const [{ data: agents }, { data: entries }, { data: projects }, plan] = await Promise.all([
    supabase.from("agents").select("id, name, description, instructions, checks, starters").eq("organization_id", org.id).order("name"),
    supabase.from("context_entries").select("id, project_id, kind, title, body").eq("organization_id", org.id).order("title"),
    supabase.from("projects").select("id, name").eq("organization_id", org.id).eq("archived", false).order("name"),
    getPlanState(org.id),
  ])
  return <Knowledge agents={agents ?? []} entries={entries ?? []} projects={projects ?? []} readOnly={plan.readOnly} />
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
