import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { ActivityIcon, BotIcon, Building2Icon, CoinsIcon, FileSpreadsheetIcon, TrendingUpIcon, UsersIcon, WalletIcon } from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { fetchAll, getAdminUsers, getOrgDirectory, lastMonths, monthKey } from "@/lib/admin-data"
import { requireSuperAdmin } from "@/lib/auth"
import { formatCurrency, formatNumber } from "@/lib/format"
import { convertAmount, getPlatformSettings } from "@/lib/platform-settings"
import { createClient } from "@/lib/supabase/server"
import { AdminPage, AdminSkeleton, StatCard } from "./admin-ui"
import { TrendChart } from "./charts"

export const metadata: Metadata = { title: "Vue d'ensemble" }

const DAY = 24 * 60 * 60 * 1000

async function Overview() {
  await requireSuperAdmin()
  const supabase = await createClient()
  const months = lastMonths(12)
  const since = months[0].start.toISOString()
  const now = new Date()
  const currentKey = monthKey(now)

  const [users, orgs, settings, counters, payments, { data: ai }, { count: pending }] = await Promise.all([
    getAdminUsers(),
    getOrgDirectory(),
    getPlatformSettings(),
    fetchAll((from, to) =>
      supabase.from("usage_counters").select("period, files_imported, rows_processed, ai_questions").range(from, to)
    ),
    fetchAll((from, to) =>
      supabase
        .from("payments")
        .select("amount, currency, validated_at, plan_code")
        .eq("status", "confirme")
        .gte("validated_at", since)
        .range(from, to)
    ),
    supabase.rpc("admin_ai_usage", { from_ts: since, to_ts: new Date(now.getTime() + DAY).toISOString() }),
    supabase.from("payments").select("id", { count: "exact", head: true }).eq("status", "en_attente"),
  ])

  const t = now.getTime()
  const active7 = users.filter((u) => u.lastSeenAt && t - new Date(u.lastSeenAt).getTime() <= 7 * DAY).length
  const active30 = users.filter((u) => u.lastSeenAt && t - new Date(u.lastSeenAt).getTime() <= 30 * DAY).length

  const totals = counters.reduce(
    (acc, c) => {
      acc.files += c.files_imported
      acc.rows += Number(c.rows_processed)
      if (c.period === currentKey) {
        acc.filesMonth += c.files_imported
        acc.aiMonth += c.ai_questions
      }
      return acc
    },
    { files: 0, rows: 0, filesMonth: 0, aiMonth: 0 }
  )

  const rates = settings.exchangeRates
  const toGnf = (amount: number, currency: string) => convertAmount(amount, currency, "GNF", rates) ?? 0
  const revenueByMonth = new Map<string, number>()
  for (const p of payments) {
    if (!p.validated_at) continue
    const k = monthKey(p.validated_at)
    revenueByMonth.set(k, (revenueByMonth.get(k) ?? 0) + toGnf(Number(p.amount), p.currency))
  }
  const costByMonth = new Map<string, number>()
  for (const row of ai ?? []) costByMonth.set(row.month, (costByMonth.get(row.month) ?? 0) + Number(row.cost_usd))

  const revenueMonth = revenueByMonth.get(currentKey) ?? 0
  const costMonth = costByMonth.get(currentKey) ?? 0
  const costMonthGnf = convertAmount(costMonth, "USD", "GNF", rates)
  const margin = costMonthGnf === null ? null : revenueMonth - costMonthGnf

  const countBy = (dates: string[]) => {
    const m = new Map<string, number>()
    for (const d of dates) m.set(monthKey(d), (m.get(monthKey(d)) ?? 0) + 1)
    return months.map((mo) => m.get(mo.key) ?? 0)
  }
  const activityByMonth = new Map<string, { files: number; ai: number }>()
  for (const c of counters) {
    const cur = activityByMonth.get(c.period) ?? { files: 0, ai: 0 }
    cur.files += c.files_imported
    cur.ai += c.ai_questions
    activityByMonth.set(c.period, cur)
  }
  const labels = months.map((m) => m.label)

  return (
    <AdminPage
      title="Vue d'ensemble"
      description="Qui utilise la plateforme, combien, et ce que cela coûte. Métadonnées uniquement : le contenu des fichiers n'est jamais visible ici."
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Utilisateurs inscrits" value={formatNumber(users.length)} icon={UsersIcon} hint={`${formatNumber(active7)} actifs sur 7 jours · ${formatNumber(active30)} sur 30 jours`} />
        <StatCard label="Organisations" value={formatNumber(orgs.size)} icon={Building2Icon} hint={`${[...orgs.values()].filter((o) => o.status === "suspendu").length} suspendue(s)`} />
        <StatCard label="Fichiers traités" value={formatNumber(totals.files)} icon={FileSpreadsheetIcon} hint={`${formatNumber(totals.filesMonth)} ce mois-ci · ${formatNumber(totals.rows)} lignes au total`} />
        <StatCard label="Questions IA du mois" value={formatNumber(totals.aiMonth)} icon={BotIcon} />
        <StatCard label="Revenus du mois" value={formatCurrency(revenueMonth, "GNF")} icon={WalletIcon} hint="Paiements confirmés, convertis en GNF" />
        <StatCard label="Coût IA du mois" value={formatCurrency(costMonth, "USD")} icon={CoinsIcon} hint={costMonthGnf !== null ? `≈ ${formatCurrency(costMonthGnf, "GNF")}` : "Taux USD non configuré"} />
        <StatCard
          label="Marge estimée du mois"
          value={margin === null ? "—" : formatCurrency(margin, "GNF")}
          icon={TrendingUpIcon}
          tone={margin !== null && margin < 0 ? "danger" : "default"}
          hint="Revenus − coût IA (hors hébergement)"
        />
        <Link href="/admin/paiements?statut=en_attente" className="rounded-xl transition-opacity hover:opacity-90">
          <StatCard
            label="Paiements à valider"
            value={formatNumber(pending ?? 0)}
            icon={ActivityIcon}
            tone={(pending ?? 0) > 0 ? "warn" : "default"}
            hint="Déclarations Orange Money en attente"
          />
        </Link>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Inscriptions</CardTitle>
            <CardDescription>Nouveaux comptes et nouvelles organisations, sur 12 mois.</CardDescription>
          </CardHeader>
          <CardContent className="mt-2">
            <TrendChart
              ariaLabel="Inscriptions par mois"
              months={labels}
              series={[
                { name: "Utilisateurs", data: countBy(users.map((u) => u.createdAt)) },
                { name: "Organisations", data: countBy([...orgs.values()].map((o) => o.createdAt)) },
              ]}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Activité</CardTitle>
            <CardDescription>Fichiers importés et questions posées à l&apos;assistant.</CardDescription>
          </CardHeader>
          <CardContent className="mt-2">
            <TrendChart
              ariaLabel="Activité par mois"
              months={labels}
              series={[
                { name: "Fichiers importés", data: months.map((m) => activityByMonth.get(m.key)?.files ?? 0) },
                { name: "Questions IA", data: months.map((m) => activityByMonth.get(m.key)?.ai ?? 0), type: "line" },
              ]}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Revenus</CardTitle>
            <CardDescription>Paiements confirmés par mois (GNF).</CardDescription>
          </CardHeader>
          <CardContent className="mt-2">
            <TrendChart
              ariaLabel="Revenus par mois"
              months={labels}
              valueSuffix=" GNF"
              series={[{ name: "Revenus", data: months.map((m) => Math.round(revenueByMonth.get(m.key) ?? 0)) }]}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Coût de l&apos;IA</CardTitle>
            <CardDescription>Dépense mensuelle auprès du fournisseur d&apos;IA (USD).</CardDescription>
          </CardHeader>
          <CardContent className="mt-2">
            <TrendChart
              ariaLabel="Coût IA par mois"
              months={labels}
              valueSuffix=" $"
              series={[{ name: "Coût IA", data: months.map((m) => Number((costByMonth.get(m.key) ?? 0).toFixed(2))), type: "line" }]}
            />
          </CardContent>
        </Card>
      </div>
    </AdminPage>
  )
}

export default function AdminOverviewPage() {
  return (
    <Suspense fallback={<AdminSkeleton cards={8} rows={4} />}>
      <Overview />
    </Suspense>
  )
}
