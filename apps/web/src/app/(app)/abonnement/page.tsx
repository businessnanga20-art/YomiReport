import type { Metadata } from "next"
import { Suspense } from "react"
import { AlertTriangleIcon, DownloadIcon, ReceiptIcon } from "lucide-react"

import { PageHeader } from "@/components/app-shell/app-shell"
import { PageSkeleton } from "@/components/app-shell/app-shell-skeleton"
import { UsageMeter } from "@/components/billing/usage-meter"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/empty-state"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { requireOrg } from "@/lib/auth"
import { PAYMENT_STATUS_LABELS, SUBSCRIPTION_STATUS_LABELS } from "@/lib/billing-schemas"
import { daysUntil, formatBytes, formatCurrency, formatDate, formatDateTime } from "@/lib/format"
import { getPlanState } from "@/lib/limits"
import { planFeatureList } from "@/lib/plan-features"
import { type BillingPeriod, getPublicPlans, periodDiscount } from "@/lib/plans"
import { convertAmount, getPlatformSettings } from "@/lib/platform-settings"
import { createClient } from "@/lib/supabase/server"
import { type ChooserPlan, PlanChooser } from "./plan-chooser"

export const metadata: Metadata = { title: "Abonnement" }

function statusVariant(status: string) {
  if (status === "actif" || status === "confirme") return "success" as const
  if (status === "essai" || status === "en_attente") return "minor" as const
  if (status === "expire" || status === "echoue") return "blocking" as const
  return "outline" as const
}

async function SubscriptionContent() {
  const { org } = await requireOrg(["org_admin"])
  const supabase = await createClient()
  const [state, plans, settings, { data: payments }] = await Promise.all([
    getPlanState(org.id),
    getPublicPlans(),
    getPlatformSettings(),
    supabase
      .from("payments")
      .select("id, plan_code, period_months, amount, currency, status, provider_reference, created_at, validated_at, invoice_number, invoice_path, rejection_reason, covered_until")
      .eq("organization_id", org.id)
      .order("created_at", { ascending: false })
      .limit(50),
  ])

  const daysLeft = daysUntil(state.periodEnd)
  const planNames = new Map(plans.map((p) => [p.code, p.name]))
  const displayCurrency = org.defaultCurrency

  const chooserPlans: ChooserPlan[] = plans
    .filter((p) => p.code !== "gratuit")
    .map((p) => {
      const offer = (months: BillingPeriod) => {
        const price = p.prices[months]
        if (!price) return null
        const eq = displayCurrency !== p.currency ? convertAmount(price, p.currency, displayCurrency, settings.exchangeRates) : null
        return {
          price: formatCurrency(price, p.currency),
          equivalent: eq !== null ? `≈ ${formatCurrency(eq, displayCurrency)}` : null,
          discount: periodDiscount(p, months),
        }
      }
      return { code: p.code, name: p.name, features: planFeatureList(p.limits), offers: { 1: offer(1), 3: offer(3), 12: offer(12) } }
    })

  const list = payments ?? []
  const hasPending = list.some((p) => p.status === "en_attente")
  const { limits, usage } = state

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-8">
      <PageHeader title="Abonnement" description="Votre formule, votre consommation du mois et vos paiements Orange Money." />

      {state.readOnly && (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-severity-blocking/25 bg-severity-blocking/5 p-4 text-sm">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-severity-blocking" aria-hidden />
          <div>
            <p className="font-medium">
              {state.status === "suspendu" ? "Abonnement suspendu" : "Abonnement expiré"} : votre organisation est en lecture seule.
            </p>
            <p className="mt-0.5 text-muted-foreground">
              Vos données ne sont pas supprimées : elles restent consultables. Choisissez une formule ci-dessous pour retrouver
              toutes les fonctions.
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardDescription>Formule actuelle</CardDescription>
            <CardTitle className="flex items-center gap-2 text-xl">
              {state.planName}
              <Badge variant={statusVariant(state.status)}>{SUBSCRIPTION_STATUS_LABELS[state.status] ?? state.status}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="mt-3 space-y-1 text-sm">
            <p>
              {state.readOnly ? "Échéance passée le " : state.status === "essai" ? "Fin de l'essai le " : "Valable jusqu'au "}
              <span className="font-medium">{formatDate(state.periodEnd)}</span>
            </p>
            {!state.readOnly && (
              <p className={daysLeft <= 7 ? "text-severity-major" : "text-muted-foreground"}>
                {daysLeft <= 0 ? "Expire aujourd'hui." : `Encore ${daysLeft} jour${daysLeft > 1 ? "s" : ""}.`}
              </p>
            )}
            <p className="pt-2 text-xs text-muted-foreground">
              Paiement prépayé par Orange Money : pas de prélèvement automatique. Un rappel vous est envoyé 7 jours puis 1 jour avant
              l&apos;échéance.
            </p>
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Consommation du mois</CardTitle>
            <CardDescription>Avertissement à 80 %, blocage doux à 100 % : les nouvelles actions sont suspendues, rien n&apos;est supprimé.</CardDescription>
          </CardHeader>
          <CardContent className="mt-4 grid gap-4 sm:grid-cols-2">
            <UsageMeter label="Fichiers importés" used={usage.files_imported} max={limits.files_per_month} />
            <UsageMeter label="Questions à l'assistant" used={usage.ai_questions} max={limits.ai_questions_per_month} />
            <UsageMeter label="Utilisateurs" used={state.members} max={limits.users} />
            <UsageMeter label="Stockage" used={Number(usage.storage_bytes)} max={limits.storage_bytes} format={formatBytes} />
          </CardContent>
        </Card>
      </div>

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Changer ou prolonger votre formule</h2>
          <p className="text-sm text-muted-foreground">
            Prix en {plans[0]?.currency ?? "GNF"}
            {displayCurrency !== (plans[0]?.currency ?? "GNF") ? `, avec un équivalent indicatif en ${displayCurrency}` : ""}. Plus la
            durée est longue, plus la remise est importante.
          </p>
        </div>
        {chooserPlans.length ? (
          <PlanChooser
            plans={chooserPlans}
            currentPlanCode={state.planCode}
            currentActive={!state.readOnly && state.status === "actif"}
            orangeMoneyNumber={settings.orangeMoneyNumber}
            orangeMoneyHolder={settings.orangeMoneyHolder}
            hasPendingPayment={hasPending}
          />
        ) : (
          <EmptyState icon={ReceiptIcon} title="Aucune formule disponible" description="Les formules payantes seront bientôt proposées." />
        )}
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Historique des paiements</CardTitle>
          <CardDescription>Les factures sont disponibles dès la validation du paiement.</CardDescription>
        </CardHeader>
        <CardContent className="mt-3">
          {list.length === 0 ? (
            <EmptyState
              icon={ReceiptIcon}
              title="Aucun paiement pour l'instant"
              description="Vos paiements Orange Money déclarés et leurs factures apparaîtront ici."
              className="py-10"
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Formule</TableHead>
                  <TableHead>Référence</TableHead>
                  <TableHead className="text-right">Montant</TableHead>
                  <TableHead>Statut</TableHead>
                  <TableHead className="text-right">Facture</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="whitespace-nowrap">{formatDateTime(p.created_at)}</TableCell>
                    <TableCell>
                      {planNames.get(p.plan_code) ?? p.plan_code} · {p.period_months} mois
                    </TableCell>
                    <TableCell className="font-mono text-xs">{p.provider_reference ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCurrency(Number(p.amount), p.currency)}</TableCell>
                    <TableCell>
                      <Badge variant={statusVariant(p.status)}>{PAYMENT_STATUS_LABELS[p.status] ?? p.status}</Badge>
                      {p.status === "echoue" && p.rejection_reason && (
                        <p className="mt-1 max-w-56 text-xs text-muted-foreground">{p.rejection_reason}</p>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {p.invoice_path ? (
                        <a
                          href={`/abonnement/factures/${p.id}`}
                          className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                        >
                          <DownloadIcon className="size-3.5" aria-hidden />
                          {p.invoice_number}
                        </a>
                      ) : p.status === "confirme" ? (
                        <span className="text-xs text-muted-foreground">En préparation</span>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

export default function SubscriptionPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={2} />}>
      <SubscriptionContent />
    </Suspense>
  )
}
