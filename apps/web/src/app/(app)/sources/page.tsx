import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader } from "@/components/app-shell/app-shell"
import { PageSkeleton } from "@/components/app-shell/app-shell-skeleton"
import { requireOrg } from "@/lib/auth"
import { type ConnectionConfig, isDatabase } from "@/lib/connections"
import { formatDate } from "@/lib/format"
import { getPlanState } from "@/lib/limits"
import { createClient } from "@/lib/supabase/server"
import { ConnectionsList } from "./connections"

export const metadata: Metadata = { title: "Sources" }
export const maxDuration = 120

async function SourcesContent() {
  const { org } = await requireOrg(["org_admin", "analyst"])
  const supabase = await createClient()
  const [{ data: rows }, { data: used }, plan] = await Promise.all([
    supabase.from("connections").select("id, kind, name, config, created_at").eq("organization_id", org.id).order("created_at"),
    supabase.from("datasets").select("connection_id").eq("organization_id", org.id).not("connection_id", "is", null),
    getPlanState(org.id),
  ])
  return (
    <ConnectionsList
      readOnly={plan.readOnly}
      connections={(rows ?? []).map((c) => {
        const config = (c.config ?? {}) as ConnectionConfig
        return {
          id: c.id,
          kind: c.kind,
          name: c.name,
          preset: config.preset ?? c.kind,
          detail: isDatabase(c.kind) ? `${config.database} sur ${config.host}` : (config.site ?? config.host ?? config.project ?? config.account ?? null),
          createdAt: formatDate(c.created_at),
          datasets: (used ?? []).filter((d) => d.connection_id === c.id).length,
        }
      })}
    />
  )
}

export default function SourcesPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-8">
      <PageHeader title="Sources" description="Services reliés à votre organisation. Dans un projet, choisissez ensuite « Connecter une source » pour importer une table, un rapport ou un fichier." />
      <Suspense fallback={<PageSkeleton rows={2} />}>
        <SourcesContent />
      </Suspense>
    </div>
  )
}
