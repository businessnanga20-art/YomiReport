import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { ClockIcon, CreditCardIcon, DownloadIcon, WalletIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/empty-state"
import { NativeSelect } from "@/components/ui/native-select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { fetchAll, getOrgDirectory, lastMonths, monthKey } from "@/lib/admin-data"
import { requireSuperAdmin } from "@/lib/auth"
import { PAYMENT_STATUS_LABELS } from "@/lib/billing-schemas"
import { formatCurrency, formatDateTime, formatNumber } from "@/lib/format"
import { convertAmount, getPlatformSettings } from "@/lib/platform-settings"
import { createClient } from "@/lib/supabase/server"
import { AdminPage, AdminSkeleton, FilterBar, FilterField, StatCard } from "../admin-ui"
import { TrendChart } from "../charts"
import { PendingPaymentActions, RetryInvoiceButton } from "./payment-actions"

export const metadata: Metadata = { title: "Paiements" }

function statusBadge(status: string) {
  const variant = status === "confirme" ? "success" : status === "en_attente" ? "major" : status === "echoue" ? "blocking" : "outline"
  return <Badge variant={variant}>{PAYMENT_STATUS_LABELS[status] ?? status}</Badge>
}

async function PaymentsContent({ searchParams }: { searchParams: PageProps<"/admin/paiements">["searchParams"] }) {
  const params = await searchParams
  await requireSuperAdmin()
  const status = typeof params.statut === "string" && params.statut in PAYMENT_STATUS_LABELS ? params.statut : ""
  const supabase = await createClient()
  const months = lastMonths(12)

  let listQuery = supabase
    .from("payments")
    .select(
      "id, organization_id, plan_code, period_months, amount, currency, provider, provider_reference, phone, status, created_at, validated_at, invoice_number, invoice_path, rejection_reason"
    )
    .order("created_at", { ascending: false })
    .limit(200)
  if (status) listQuery = listQuery.eq("status", status)

  const [{ data: list }, confirmed, orgs, settings, { data: plans }] = await Promise.all([
    listQuery,
    fetchAll((f, t) =>
      supabase
        .from("payments")
        .select("amount, currency, plan_code, validated_at")
        .eq("status", "confirme")
        .gte("validated_at", months[0].start.toISOString())
        .range(f, t)
    ),
    getOrgDirectory(),
    getPlatformSettings(),
    supabase.from("plans").select("code, name").order("sort_order"),
  ])

  const planName = new Map((plans ?? []).map((p) => [p.code, p.name]))
  const toGnf = (a: number, c: string) => convertAmount(a, c, "GNF", settings.exchangeRates) ?? 0
  const byMonthPlan = new Map<string, Map<string, number>>()
  const totalByPlan = new Map<string, number>()
  for (const p of confirmed) {
    if (!p.validated_at) continue
    const v = toGnf(Number(p.amount), p.currency)
    const m = byMonthPlan.get(p.plan_code) ?? new Map<string, number>()
    m.set(monthKey(p.validated_at), (m.get(monthKey(p.validated_at)) ?? 0) + v)
    byMonthPlan.set(p.plan_code, m)
    totalByPlan.set(p.plan_code, (totalByPlan.get(p.plan_code) ?? 0) + v)
  }
  const current = months[months.length - 1].key
  const revenueMonth = [...byMonthPlan.values()].reduce((s, m) => s + (m.get(current) ?? 0), 0)
  const pending = (list ?? []).filter((p) => p.status === "en_attente").length

  return (
    <AdminPage
      title="Paiements"
      description="Déclarations Orange Money à valider, historique des paiements et revenus. Vérifiez chaque transaction sur le compte Orange Money avant de valider."
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Revenus du mois" value={formatCurrency(revenueMonth, "GNF")} icon={WalletIcon} />
        <StatCard label="Revenus sur 12 mois" value={formatCurrency([...totalByPlan.values()].reduce((a, b) => a + b, 0), "GNF")} icon={CreditCardIcon} />
        <StatCard label="En attente de validation" value={formatNumber(pending)} icon={ClockIcon} tone={pending ? "warn" : "default"} hint={status && status !== "en_attente" ? "Dans la sélection affichée" : undefined} />
      </div>

      {byMonthPlan.size > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Revenus par mois et par formule</CardTitle>
            <CardDescription>Paiements confirmés, convertis en GNF.</CardDescription>
          </CardHeader>
          <CardContent className="mt-2">
            <TrendChart
              ariaLabel="Revenus par mois et par formule"
              months={months.map((m) => m.label)}
              valueSuffix=" GNF"
              series={[...byMonthPlan.entries()].map(([code, m]) => ({
                name: planName.get(code) ?? code,
                stack: "revenus",
                data: months.map((mo) => Math.round(m.get(mo.key) ?? 0)),
              }))}
            />
          </CardContent>
        </Card>
      )}

      <FilterBar action="/admin/paiements">
        <FilterField label="Statut" htmlFor="statut">
          <NativeSelect id="statut" name="statut" defaultValue={status} className="w-48 [&_select]:h-9">
            <option value="">Tous</option>
            {Object.entries(PAYMENT_STATUS_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </NativeSelect>
        </FilterField>
        <Button type="submit" className="h-9">
          Filtrer
        </Button>
      </FilterBar>

      {(list ?? []).length === 0 ? (
        <EmptyState icon={CreditCardIcon} title="Aucun paiement" description={status ? "Aucun paiement avec ce statut." : "Les paiements déclarés par les organisations apparaîtront ici."} />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card shadow-soft">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Déclaré le</TableHead>
                <TableHead>Organisation</TableHead>
                <TableHead>Formule</TableHead>
                <TableHead>Référence Orange Money</TableHead>
                <TableHead className="text-right">Montant</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(list ?? []).map((p) => {
                const org = orgs.get(p.organization_id)?.name ?? "—"
                const amount = formatCurrency(Number(p.amount), p.currency)
                return (
                  <TableRow key={p.id}>
                    <TableCell className="whitespace-nowrap">{formatDateTime(p.created_at)}</TableCell>
                    <TableCell>
                      <Link href={`/admin/organisations/${p.organization_id}`} className="font-medium hover:underline">
                        {org}
                      </Link>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {planName.get(p.plan_code) ?? p.plan_code} · {p.period_months} mois
                    </TableCell>
                    <TableCell>
                      <p className="font-mono text-xs">{p.provider_reference ?? "—"}</p>
                      {p.phone && <p className="text-xs text-muted-foreground">{p.phone}</p>}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap tabular-nums">{amount}</TableCell>
                    <TableCell>
                      {statusBadge(p.status)}
                      {p.validated_at && p.status !== "en_attente" && (
                        <p className="mt-1 text-xs text-muted-foreground">le {formatDateTime(p.validated_at)}</p>
                      )}
                      {p.rejection_reason && <p className="mt-1 max-w-48 text-xs text-muted-foreground">{p.rejection_reason}</p>}
                    </TableCell>
                    <TableCell className="text-right">
                      {p.status === "en_attente" ? (
                        <PendingPaymentActions
                          paymentId={p.id}
                          summary={`${org} · ${planName.get(p.plan_code) ?? p.plan_code} ${p.period_months} mois · ${amount} · réf. ${p.provider_reference ?? "—"}`}
                        />
                      ) : p.status === "confirme" && p.invoice_path ? (
                        <a href={`/abonnement/factures/${p.id}`} className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
                          <DownloadIcon className="size-3.5" aria-hidden />
                          {p.invoice_number}
                        </a>
                      ) : p.status === "confirme" ? (
                        <RetryInvoiceButton paymentId={p.id} />
                      ) : null}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </AdminPage>
  )
}

export default function AdminPaymentsPage(props: PageProps<"/admin/paiements">) {
  return (
    <Suspense fallback={<AdminSkeleton cards={3} rows={10} />}>
      <PaymentsContent searchParams={props.searchParams} />
    </Suspense>
  )
}
