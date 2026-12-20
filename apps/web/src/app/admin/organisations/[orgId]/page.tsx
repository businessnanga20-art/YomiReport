import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import { ArrowLeftIcon } from "lucide-react"
import { z } from "zod"

import { UsageMeter } from "@/components/billing/usage-meter"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { getAdminOrgs } from "@/lib/admin-orgs"
import { requireSuperAdmin } from "@/lib/auth"
import { PAYMENT_STATUS_LABELS } from "@/lib/billing-schemas"
import { formatBytes, formatCurrency, formatDate, formatDateTime, formatNumber, formatRelative } from "@/lib/format"
import { ROLE_LABELS, type Role } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"
import { AdminPage, AdminSkeleton, effectiveStatus, StatCard, subscriptionBadge } from "../../admin-ui"
import { OrgActions } from "./org-actions"

export const metadata: Metadata = { title: "Organisation" }

async function OrgDetail({ params }: { params: PageProps<"/admin/organisations/[orgId]">["params"] }) {
  const { orgId } = await params
  await requireSuperAdmin()
  if (!z.string().uuid().safeParse(orgId).success) notFound()
  const [org] = await getAdminOrgs(orgId)
  if (!org) notFound()

  const supabase = await createClient()
  const [{ data: members }, { data: payments }, { data: logs }, { data: plans }] = await Promise.all([
    supabase.rpc("organization_members", { org_id: orgId }),
    supabase
      .from("payments")
      .select("id, plan_code, period_months, amount, currency, status, provider_reference, created_at, invoice_number")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("activity_log")
      .select("id, action, entity, created_at, user_id")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(15),
    supabase.from("plans").select("code, name").order("sort_order"),
  ])

  const status = effectiveStatus(org.subscriptionStatus, org.periodEnd)

  return (
    <AdminPage
      title={org.name}
      description={`Créée le ${formatDate(org.createdAt)} · ${org.country} · identifiant ${org.slug}`}
      actions={
        <Link href="/admin/organisations" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeftIcon className="size-4" />
          Toutes les organisations
        </Link>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Formule"
          value={org.planName ?? "—"}
          hint={
            <span className="inline-flex items-center gap-1.5">
              {subscriptionBadge(status)} {org.periodEnd ? `jusqu'au ${formatDate(org.periodEnd)}` : ""}
            </span>
          }
        />
        <StatCard label="Projets" value={formatNumber(org.projects)} hint={`${formatNumber(org.datasets)} jeux de données`} />
        <StatCard label="Stockage" value={formatBytes(org.storageBytes)} hint={`${formatNumber(org.files)} fichiers (tailles seulement)`} />
        <StatCard
          label="Statut"
          value={org.status === "suspendu" ? "Suspendue" : "Active"}
          tone={org.status === "suspendu" ? "danger" : "success"}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Consommation du mois</CardTitle>
          <CardDescription>Par rapport aux limites de la formule {org.planName ?? ""}.</CardDescription>
        </CardHeader>
        <CardContent className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <UsageMeter label="Fichiers importés" used={org.usage.files} max={org.limits.files_per_month} />
          <UsageMeter label="Questions IA" used={org.usage.ai} max={org.limits.ai_questions_per_month} />
          <UsageMeter label="Utilisateurs" used={org.members} max={org.limits.users} />
          <UsageMeter label="Stockage" used={org.storageBytes} max={org.limits.storage_bytes} format={formatBytes} />
        </CardContent>
      </Card>

      <OrgActions
        orgId={org.id}
        orgName={org.name}
        suspended={org.status === "suspendu"}
        planCode={org.planCode}
        defaultEndDate={defaultEndDate(org.periodEnd)}
        plans={(plans ?? []).map((p) => ({ code: p.code, name: p.name }))}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Membres</CardTitle>
          </CardHeader>
          <CardContent className="mt-2">
            <ul className="divide-y text-sm">
              {(members ?? []).map((m) => (
                <li key={m.user_id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{m.full_name || m.email}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {m.email} · {m.last_seen_at ? `vu ${formatRelative(m.last_seen_at)}` : "jamais connecté"}
                    </p>
                  </div>
                  <Badge variant="outline">{ROLE_LABELS[m.role as Role] ?? m.role}</Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Activité récente</CardTitle>
            <CardDescription>
              <Link href={`/admin/journal?organisation=${org.id}`} className="text-primary hover:underline">
                Voir tout le journal
              </Link>
            </CardDescription>
          </CardHeader>
          <CardContent className="mt-2">
            {(logs ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucune activité enregistrée.</p>
            ) : (
              <ul className="divide-y text-sm">
                {(logs ?? []).map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="font-mono text-xs">{l.action}</span>
                    <span className="text-xs whitespace-nowrap text-muted-foreground">{formatDateTime(l.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Paiements</CardTitle>
        </CardHeader>
        <CardContent className="mt-2">
          {(payments ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucun paiement.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Formule</TableHead>
                  <TableHead>Référence</TableHead>
                  <TableHead className="text-right">Montant</TableHead>
                  <TableHead>Statut</TableHead>
                  <TableHead>Facture</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(payments ?? []).map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>{formatDateTime(p.created_at)}</TableCell>
                    <TableCell>
                      {p.plan_code} · {p.period_months} mois
                    </TableCell>
                    <TableCell className="font-mono text-xs">{p.provider_reference ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCurrency(Number(p.amount), p.currency)}</TableCell>
                    <TableCell>{PAYMENT_STATUS_LABELS[p.status] ?? p.status}</TableCell>
                    <TableCell className="font-mono text-xs">{p.invoice_number ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </AdminPage>
  )
}

export default function AdminOrgPage(props: PageProps<"/admin/organisations/[orgId]">) {
  return (
    <Suspense fallback={<AdminSkeleton />}>
      <OrgDetail params={props.params} />
    </Suspense>
  )
}

/** Fin de période proposée par défaut : la fin actuelle, ou dans 30 jours si elle est plus proche. */
function defaultEndDate(periodEnd: string | null): string {
  const fallback = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
  const end = periodEnd && new Date(periodEnd) > fallback ? new Date(periodEnd) : fallback
  return end.toISOString().slice(0, 10)
}
