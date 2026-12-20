import type { Metadata } from "next"
import { Suspense } from "react"
import { BarChart3Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/empty-state"
import { NativeSelect } from "@/components/ui/native-select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { getAdminUsers, getOrgDirectory } from "@/lib/admin-data"
import { requireSuperAdmin } from "@/lib/auth"
import { formatNumber } from "@/lib/format"
import { createClient } from "@/lib/supabase/server"
import { AdminPage, AdminSkeleton, FilterBar, FilterField } from "../admin-ui"

export const metadata: Metadata = { title: "Utilisation détaillée" }

const PERIODS: Record<string, { label: string; days: number | null }> = {
  mois: { label: "Mois en cours", days: null },
  "30j": { label: "30 derniers jours", days: 30 },
  "90j": { label: "3 derniers mois", days: 90 },
  "365j": { label: "12 derniers mois", days: 365 },
}

type Totals = { imports: number; audits: number; corrections: number; reports: number; ai: number; exports: number }
const zero = (): Totals => ({ imports: 0, audits: 0, corrections: 0, reports: 0, ai: 0, exports: 0 })

function Cells({ t }: { t: Totals }) {
  return (
    <>
      {[t.imports, t.audits, t.corrections, t.reports, t.ai, t.exports].map((v, i) => (
        <TableCell key={i} className="text-right tabular-nums">
          {v ? formatNumber(v) : <span className="text-muted-foreground">0</span>}
        </TableCell>
      ))}
    </>
  )
}

function Heads() {
  return (
    <>
      {["Imports", "Audits", "Corrections", "Rapports", "Questions IA", "Exports"].map((h) => (
        <TableHead key={h} className="text-right">
          {h}
        </TableHead>
      ))}
    </>
  )
}

async function UsageContent({ searchParams }: { searchParams: PageProps<"/admin/utilisation">["searchParams"] }) {
  const params = await searchParams
  await requireSuperAdmin()
  const key = typeof params.periode === "string" && params.periode in PERIODS ? params.periode : "mois"
  const supabase = await createClient()
  const now = new Date()
  const days = PERIODS[key].days
  const from = days ? new Date(now.getTime() - days * 86_400_000) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))

  const [{ data, error }, orgs, users] = await Promise.all([
    supabase.rpc("admin_usage", { from_ts: from.toISOString(), to_ts: new Date(now.getTime() + 60_000).toISOString() }),
    getOrgDirectory(),
    getAdminUsers(),
  ])
  const userBy = new Map(users.map((u) => [u.id, u]))

  const byOrg = new Map<string, Totals>()
  const rows = (data ?? []).map((r) => {
    const t: Totals = {
      imports: Number(r.imports),
      audits: Number(r.audits),
      corrections: Number(r.corrections),
      reports: Number(r.reports),
      ai: Number(r.ai_questions),
      exports: Number(r.exports),
    }
    const o = byOrg.get(r.organization_id) ?? zero()
    for (const k of Object.keys(t) as (keyof Totals)[]) o[k] += t[k]
    byOrg.set(r.organization_id, o)
    return { orgId: r.organization_id, userId: r.user_id, t }
  })
  const sum = (t: Totals) => t.imports + t.audits + t.corrections + t.reports + t.ai + t.exports
  const orgRows = [...byOrg.entries()].sort((a, b) => sum(b[1]) - sum(a[1]))
  rows.sort((a, b) => sum(b.t) - sum(a.t))

  return (
    <AdminPage title="Utilisation détaillée" description="Actions réalisées par organisation et par utilisateur (compteurs uniquement).">
      <FilterBar action="/admin/utilisation">
        <FilterField label="Période" htmlFor="periode">
          <NativeSelect id="periode" name="periode" defaultValue={key} className="w-48 [&_select]:h-9">
            {Object.entries(PERIODS).map(([k, p]) => (
              <option key={k} value={k}>
                {p.label}
              </option>
            ))}
          </NativeSelect>
        </FilterField>
        <Button type="submit" className="h-9">
          Afficher
        </Button>
      </FilterBar>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          Impossible de calculer l&apos;utilisation pour le moment. Réessayez dans un instant.
        </p>
      ) : orgRows.length === 0 ? (
        <EmptyState icon={BarChart3Icon} title="Aucune activité sur cette période" description="Choisissez une période plus longue." />
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Par organisation</CardTitle>
              <CardDescription>{PERIODS[key].label}</CardDescription>
            </CardHeader>
            <CardContent className="mt-2 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Organisation</TableHead>
                    <Heads />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orgRows.map(([orgId, t]) => (
                    <TableRow key={orgId}>
                      <TableCell className="font-medium">{orgs.get(orgId)?.name ?? "Organisation supprimée"}</TableCell>
                      <Cells t={t} />
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Par utilisateur</CardTitle>
            </CardHeader>
            <CardContent className="mt-2 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Utilisateur</TableHead>
                    <TableHead>Organisation</TableHead>
                    <Heads />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => {
                    const u = r.userId ? userBy.get(r.userId) : undefined
                    return (
                      <TableRow key={`${r.orgId}-${r.userId}`}>
                        <TableCell>
                          {u ? (
                            <>
                              <p className="font-medium">{u.fullName || u.email}</p>
                              <p className="text-xs text-muted-foreground">{u.email}</p>
                            </>
                          ) : (
                            <span className="text-muted-foreground">Traitement automatique</span>
                          )}
                        </TableCell>
                        <TableCell>{orgs.get(r.orgId)?.name ?? "—"}</TableCell>
                        <Cells t={r.t} />
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </AdminPage>
  )
}

export default function AdminUsagePage(props: PageProps<"/admin/utilisation">) {
  return (
    <Suspense fallback={<AdminSkeleton cards={0} rows={10} />}>
      <UsageContent searchParams={props.searchParams} />
    </Suspense>
  )
}
