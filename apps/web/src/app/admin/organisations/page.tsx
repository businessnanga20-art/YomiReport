import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { Building2Icon, SearchIcon } from "lucide-react"

import { FormAlert } from "@/components/forms/field"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { getAdminOrgs } from "@/lib/admin-orgs"
import { requireSuperAdmin } from "@/lib/auth"
import { formatBytes, formatDate, formatNumber } from "@/lib/format"
import { AdminPage, AdminSkeleton, effectiveStatus, FilterBar, FilterField, subscriptionBadge } from "../admin-ui"

export const metadata: Metadata = { title: "Organisations" }

function Ratio({ used, max }: { used: number; max?: number }) {
  if (!max) return <span className="tabular-nums">{formatNumber(used)}</span>
  const pct = used / max
  return (
    <span className={pct >= 1 ? "text-severity-blocking" : pct >= 0.8 ? "text-severity-major" : undefined}>
      <span className="tabular-nums">{formatNumber(used)}</span>
      <span className="text-muted-foreground"> / {formatNumber(max)}</span>
    </span>
  )
}

async function OrgsContent({ searchParams }: { searchParams: PageProps<"/admin/organisations">["searchParams"] }) {
  const params = await searchParams
  await requireSuperAdmin()
  const q = typeof params.q === "string" ? params.q.trim().toLowerCase() : ""
  const plan = typeof params.formule === "string" ? params.formule : ""
  const orgs = await getAdminOrgs()

  const filtered = orgs.filter(
    (o) => (!q || o.name.toLowerCase().includes(q) || o.slug.includes(q)) && (!plan || o.planCode === plan)
  )

  return (
    <AdminPage title="Organisations" description={`${formatNumber(orgs.length)} organisations. Volumes et consommation du mois en cours.`}>
      {params.supprimee === "1" && <FormAlert tone="success" message="L'organisation et tous ses fichiers ont été supprimés définitivement." />}
      <FilterBar action="/admin/organisations">
        <FilterField label="Recherche" htmlFor="q">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden />
            <Input id="q" name="q" defaultValue={q} placeholder="Nom de l'organisation" className="h-9 w-64 pl-8" />
          </div>
        </FilterField>
        <FilterField label="Formule" htmlFor="formule">
          <NativeSelect id="formule" name="formule" defaultValue={plan} className="w-40 [&_select]:h-9">
            <option value="">Toutes</option>
            <option value="gratuit">Gratuit</option>
            <option value="pro">Pro</option>
            <option value="equipe">Équipe</option>
          </NativeSelect>
        </FilterField>
        <Button type="submit" className="h-9">
          Filtrer
        </Button>
      </FilterBar>

      {filtered.length === 0 ? (
        <EmptyState icon={Building2Icon} title="Aucune organisation trouvée" description="Modifiez la recherche ou les filtres." />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card shadow-soft">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Organisation</TableHead>
                <TableHead>Formule</TableHead>
                <TableHead>Abonnement</TableHead>
                <TableHead>Échéance</TableHead>
                <TableHead className="text-right">Utilisateurs</TableHead>
                <TableHead className="text-right">Projets</TableHead>
                <TableHead className="text-right">Jeux de données</TableHead>
                <TableHead className="text-right">Stockage</TableHead>
                <TableHead className="text-right">Fichiers du mois</TableHead>
                <TableHead className="text-right">Questions IA du mois</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((o) => (
                <TableRow key={o.id}>
                  <TableCell>
                    <Link href={`/admin/organisations/${o.id}`} className="font-medium hover:underline">
                      {o.name}
                    </Link>
                    {o.status === "suspendu" && (
                      <Badge variant="blocking" className="ml-2 align-middle">
                        Suspendue
                      </Badge>
                    )}
                    <p className="text-xs text-muted-foreground">Créée le {formatDate(o.createdAt)}</p>
                  </TableCell>
                  <TableCell>{o.planName ?? "—"}</TableCell>
                  <TableCell>{subscriptionBadge(effectiveStatus(o.subscriptionStatus, o.periodEnd))}</TableCell>
                  <TableCell className="whitespace-nowrap">{o.periodEnd ? formatDate(o.periodEnd) : "—"}</TableCell>
                  <TableCell className="text-right">
                    <Ratio used={o.members} max={o.limits.users} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(o.projects)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(o.datasets)}</TableCell>
                  <TableCell className="text-right whitespace-nowrap tabular-nums">{formatBytes(o.storageBytes)}</TableCell>
                  <TableCell className="text-right">
                    <Ratio used={o.usage.files} max={o.limits.files_per_month} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Ratio used={o.usage.ai} max={o.limits.ai_questions_per_month} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </AdminPage>
  )
}

export default function AdminOrgsPage(props: PageProps<"/admin/organisations">) {
  return (
    <Suspense fallback={<AdminSkeleton cards={0} rows={10} />}>
      <OrgsContent searchParams={props.searchParams} />
    </Suspense>
  )
}
