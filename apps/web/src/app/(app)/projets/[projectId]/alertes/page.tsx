import type { Metadata } from "next"
import Link from "next/link"
import { BellIcon } from "lucide-react"

import { AlertsBoard } from "@/components/alerts/alerts-board"
import { type AlertIndicator, type AlertRecord, canWatch } from "@/components/alerts/types"
import { isDateColumn } from "@/components/indicators/plan-builder"
import { AutoRefresh } from "@/components/jobs/auto-refresh"
import { buttonVariants } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { INDICATOR_COLUMNS, loadSources, toIndicatorRecord } from "@/lib/indicators"
import { getProject } from "@/lib/projects"
import { canEdit } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Alertes" }

export default async function AlertsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  const { org, role, project } = await getProject(projectId)
  const editable = canEdit(role) && !project.archived
  const supabase = await createClient()
  const [{ data: alertRows }, { data: eventRows }, { data: indicatorRows }, { data: jobs }] = await Promise.all([
    supabase.from("alerts").select("*").eq("project_id", projectId).eq("organization_id", org.id).order("created_at"),
    supabase
      .from("alert_events")
      .select("id, message, created_at, read_at, alerts ( name )")
      .eq("project_id", projectId)
      .eq("organization_id", org.id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase.from("indicators").select(INDICATOR_COLUMNS).eq("project_id", projectId).eq("organization_id", org.id).order("created_at"),
    supabase
      .from("jobs")
      .select("id")
      .eq("organization_id", org.id)
      .eq("type", "alert_check")
      .eq("payload->>project_id", projectId)
      .in("status", ["en_attente", "en_cours"])
      .limit(1),
  ])

  const scalar = (indicatorRows ?? []).map(toIndicatorRecord).filter((i) => canWatch(i.definition.plan))
  const sources = await loadSources(
    org.id,
    scalar.map((i) => i.definition.dataset_id),
    projectId
  )
  const indicators: AlertIndicator[] = scalar.map((i) => {
    const dateColumns = (sources.get(i.definition.dataset_id)?.columns ?? []).filter(isDateColumn).map((c) => c.name)
    const own = (i.definition.plan.period as { column?: string } | null | undefined)?.column
    return { id: i.id, name: i.name, format: i.format, unit: i.unit, dateColumns, defaultDateColumn: dateColumns.find((c) => c === own) ?? dateColumns[0] ?? null }
  })
  const alerts: AlertRecord[] = (alertRows ?? []).map((a) => ({
    id: a.id,
    name: a.name,
    indicatorId: a.indicator_id,
    condition: a.condition as AlertRecord["condition"],
    threshold: a.threshold === null ? null : Number(a.threshold),
    dateColumn: a.date_column,
    granularity: a.granularity as AlertRecord["granularity"],
    active: a.active,
    state: a.state as AlertRecord["state"],
    lastMessage: a.last_message,
    lastCheckedAt: a.last_checked_at,
  }))
  const checking = Boolean(jobs?.length)

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-8">
      {checking && <AutoRefresh intervalMs={3000} />}
      {!indicators.length && !alerts.length && editable ? (
        <EmptyState
          icon={BellIcon}
          title="Créez d'abord un indicateur"
          description="Une alerte surveille un indicateur qui donne un seul chiffre, par exemple le total des ventes ou un taux de présence."
          action={
            <Link href={`/projets/${projectId}/indicateurs`} className={buttonVariants({ variant: "default" })}>
              Ouvrir les indicateurs
            </Link>
          }
        />
      ) : (
        <AlertsBoard
          projectId={projectId}
          alerts={alerts}
          events={(eventRows ?? []).map((e) => ({
            id: e.id,
            alertName: (e.alerts as unknown as { name: string } | null)?.name ?? "Alerte",
            message: e.message,
            createdAt: e.created_at,
            unread: !e.read_at,
          }))}
          indicators={indicators}
          editable={editable}
          checking={checking}
        />
      )}
    </div>
  )
}
