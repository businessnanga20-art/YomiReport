import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { AlertTriangleIcon, BotIcon, CoinsIcon, HashIcon } from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/empty-state"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { getOrgDirectory, lastMonths, monthKey } from "@/lib/admin-data"
import { requireSuperAdmin } from "@/lib/auth"
import { formatCurrency, formatNumber } from "@/lib/format"
import { getPlatformSettings } from "@/lib/platform-settings"
import { createClient } from "@/lib/supabase/server"
import { AdminPage, AdminSkeleton, StatCard } from "../admin-ui"
import { TrendChart } from "../charts"

export const metadata: Metadata = { title: "Coûts IA" }

const FEATURE_LABELS: Record<string, string> = {
  audit: "Audit",
  assistant: "Assistant",
  rapport: "Rapports",
  regle: "Règles",
  indicateur: "Indicateurs",
  role: "Rôles des colonnes",
}

const usd = (v: number) => formatCurrency(v, "USD")

async function AiCostsContent() {
  await requireSuperAdmin()
  const supabase = await createClient()
  const months = lastMonths(12)
  const now = new Date()
  const current = monthKey(now)
  const [{ data, error }, orgs, settings] = await Promise.all([
    supabase.rpc("admin_ai_usage", {
      from_ts: months[0].start.toISOString(),
      to_ts: new Date(now.getTime() + 60_000).toISOString(),
    }),
    getOrgDirectory(),
    getPlatformSettings(),
  ])
  const rows = data ?? []

  type Agg = { calls: number; tin: number; tout: number; cost: number; costMonth: number; tokensMonth: number }
  const byOrg = new Map<string, Agg>()
  const byFeature = new Map<string, { month: number; year: number; calls: number }>()
  const byMonthFeature = new Map<string, Map<string, number>>()
  let costMonth = 0
  let tokensMonth = 0
  let callsMonth = 0

  for (const r of rows) {
    const cost = Number(r.cost_usd)
    const tokens = Number(r.tokens_in) + Number(r.tokens_out)
    const key = r.organization_id ?? "plateforme"
    const a = byOrg.get(key) ?? { calls: 0, tin: 0, tout: 0, cost: 0, costMonth: 0, tokensMonth: 0 }
    a.calls += Number(r.calls)
    a.tin += Number(r.tokens_in)
    a.tout += Number(r.tokens_out)
    a.cost += cost
    if (r.month === current) {
      a.costMonth += cost
      a.tokensMonth += tokens
      costMonth += cost
      tokensMonth += tokens
      callsMonth += Number(r.calls)
    }
    byOrg.set(key, a)

    const f = byFeature.get(r.feature) ?? { month: 0, year: 0, calls: 0 }
    f.year += cost
    f.calls += Number(r.calls)
    if (r.month === current) f.month += cost
    byFeature.set(r.feature, f)

    const m = byMonthFeature.get(r.feature) ?? new Map<string, number>()
    m.set(r.month, (m.get(r.month) ?? 0) + cost)
    byMonthFeature.set(r.feature, m)
  }

  const threshold = settings.aiCostAlertUsd
  const alerts = [...byOrg.entries()].filter(([, a]) => threshold > 0 && a.costMonth >= threshold)
  const orgRows = [...byOrg.entries()].sort((a, b) => b[1].costMonth - a[1].costMonth || b[1].cost - a[1].cost)

  return (
    <AdminPage title="Coûts IA" description="Jetons consommés et coût par organisation et par fonctionnalité. Aucune question ni réponse n'est visible ici.">
      {error && (
        <p role="alert" className="text-sm text-destructive">
          Les coûts IA n&apos;ont pas pu être chargés. Réessayez dans un instant.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Coût du mois" value={usd(costMonth)} icon={CoinsIcon} />
        <StatCard label="Jetons du mois" value={formatNumber(tokensMonth)} icon={HashIcon} />
        <StatCard label="Appels du mois" value={formatNumber(callsMonth)} icon={BotIcon} />
      </div>

      {alerts.length > 0 && (
        <div role="alert" className="rounded-xl border border-severity-major/30 bg-severity-major/10 p-4 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangleIcon className="size-4 text-severity-major" aria-hidden />
            Dépassement du seuil d&apos;alerte ({usd(threshold)} par organisation et par mois)
          </p>
          <ul className="mt-2 space-y-1">
            {alerts.map(([id, a]) => (
              <li key={id}>
                {orgs.get(id)?.name ?? "Plateforme"} : <span className="font-medium tabular-nums">{usd(a.costMonth)}</span> ce mois-ci
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">
            Seuil modifiable dans{" "}
            <Link href="/admin/reglages" className="text-primary hover:underline">
              Réglages
            </Link>
            .
          </p>
        </div>
      )}

      {rows.length === 0 ? (
        <EmptyState icon={BotIcon} title="Aucune consommation d'IA enregistrée" description="Les coûts apparaîtront dès les premières utilisations de l'assistant ou de l'audit." />
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Évolution par fonctionnalité</CardTitle>
              <CardDescription>Coût mensuel en dollars américains.</CardDescription>
            </CardHeader>
            <CardContent className="mt-2">
              <TrendChart
                ariaLabel="Coût IA par mois et par fonctionnalité"
                months={months.map((m) => m.label)}
                valueSuffix=" $"
                series={[...byMonthFeature.entries()].map(([feature, m]) => ({
                  name: FEATURE_LABELS[feature] ?? feature,
                  stack: "cout",
                  data: months.map((mo) => Number((m.get(mo.key) ?? 0).toFixed(4))),
                }))}
              />
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Par organisation</CardTitle>
              </CardHeader>
              <CardContent className="mt-2 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Organisation</TableHead>
                      <TableHead className="text-right">Jetons du mois</TableHead>
                      <TableHead className="text-right">Coût du mois</TableHead>
                      <TableHead className="text-right">Jetons (12 mois)</TableHead>
                      <TableHead className="text-right">Coût (12 mois)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {orgRows.map(([id, a]) => (
                      <TableRow key={id}>
                        <TableCell className="font-medium">{orgs.get(id)?.name ?? "Plateforme / supprimée"}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatNumber(a.tokensMonth)}</TableCell>
                        <TableCell className={`text-right tabular-nums ${threshold > 0 && a.costMonth >= threshold ? "text-severity-major" : ""}`}>
                          {usd(a.costMonth)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatNumber(a.tin + a.tout)}</TableCell>
                        <TableCell className="text-right tabular-nums">{usd(a.cost)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Par fonctionnalité</CardTitle>
              </CardHeader>
              <CardContent className="mt-2">
                <ul className="divide-y text-sm">
                  {[...byFeature.entries()]
                    .sort((a, b) => b[1].year - a[1].year)
                    .map(([feature, f]) => (
                      <li key={feature} className="flex items-center justify-between gap-2 py-2">
                        <span>{FEATURE_LABELS[feature] ?? feature}</span>
                        <span className="text-right tabular-nums">
                          {usd(f.month)}
                          <span className="block text-xs text-muted-foreground">{usd(f.year)} sur 12 mois</span>
                        </span>
                      </li>
                    ))}
                </ul>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </AdminPage>
  )
}

export default function AdminAiCostsPage() {
  return (
    <Suspense fallback={<AdminSkeleton cards={3} rows={8} />}>
      <AiCostsContent />
    </Suspense>
  )
}
