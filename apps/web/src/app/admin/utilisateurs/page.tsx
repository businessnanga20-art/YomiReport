import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { MailIcon, SearchIcon, UsersIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { getAdminUsers, getOrgDirectory } from "@/lib/admin-data"
import { requireSuperAdmin } from "@/lib/auth"
import { formatDate, formatNumber, formatRelative, isPast } from "@/lib/format"
import { ROLE_LABELS, type Role } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"
import { AdminPage, AdminSkeleton, FilterBar, FilterField } from "../admin-ui"
import { ResendInvitationButton, UserActions } from "./user-actions"

export const metadata: Metadata = { title: "Utilisateurs" }

async function UsersContent({ searchParams }: { searchParams: PageProps<"/admin/utilisateurs">["searchParams"] }) {
  const params = await searchParams
  const me = await requireSuperAdmin()
  const q = typeof params.q === "string" ? params.q.trim().toLowerCase() : ""
  const status = typeof params.statut === "string" ? params.statut : ""

  const supabase = await createClient()
  const [users, orgs, { data: memberships }, { data: invitations }] = await Promise.all([
    getAdminUsers(),
    getOrgDirectory(),
    supabase.from("memberships").select("user_id, organization_id, role"),
    supabase
      .from("invitations")
      .select("id, email, role, organization_id, expires_at, created_at")
      .is("accepted_at", null)
      .order("created_at", { ascending: false })
      .limit(100),
  ])

  const byUser = new Map<string, { org: string; orgId: string; role: Role }[]>()
  for (const m of memberships ?? []) {
    const list = byUser.get(m.user_id) ?? []
    list.push({ orgId: m.organization_id, org: orgs.get(m.organization_id)?.name ?? "—", role: m.role as Role })
    byUser.set(m.user_id, list)
  }

  const filtered = users.filter((u) => {
    if (status && u.status !== status) return false
    if (!q) return true
    const orgNames = (byUser.get(u.id) ?? []).map((m) => m.org.toLowerCase()).join(" ")
    return u.email.toLowerCase().includes(q) || (u.fullName ?? "").toLowerCase().includes(q) || orgNames.includes(q)
  })

  return (
    <AdminPage title="Utilisateurs" description={`${formatNumber(users.length)} comptes inscrits sur la plateforme.`}>
      <FilterBar action="/admin/utilisateurs">
        <FilterField label="Recherche" htmlFor="q">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden />
            <Input id="q" name="q" defaultValue={q} placeholder="Nom, e-mail ou organisation" className="h-9 w-72 pl-8" />
          </div>
        </FilterField>
        <FilterField label="Statut" htmlFor="statut">
          <NativeSelect id="statut" name="statut" defaultValue={status} className="w-40 [&_select]:h-9">
            <option value="">Tous</option>
            <option value="actif">Actifs</option>
            <option value="suspendu">Suspendus</option>
          </NativeSelect>
        </FilterField>
        <Button type="submit" className="h-9">
          Filtrer
        </Button>
        {(q || status) && (
          <Link href="/admin/utilisateurs" className="h-9 px-2 text-sm leading-9 text-muted-foreground hover:text-foreground">
            Effacer
          </Link>
        )}
      </FilterBar>

      {filtered.length === 0 ? (
        <EmptyState icon={UsersIcon} title="Aucun utilisateur trouvé" description="Modifiez la recherche ou les filtres." />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card shadow-soft">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Utilisateur</TableHead>
                <TableHead>Organisation(s) et rôle</TableHead>
                <TableHead>Inscription</TableHead>
                <TableHead>Dernière connexion</TableHead>
                <TableHead className="text-right">Connexions</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead className="w-10">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((u) => {
                const lastLogin = u.lastSignInAt ?? u.lastSeenAt
                return (
                  <TableRow key={u.id}>
                    <TableCell>
                      <p className="font-medium">
                        {u.fullName || "—"}
                        {u.isSuperAdmin && (
                          <Badge variant="outline" className="ml-2 align-middle">
                            Super-admin
                          </Badge>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">{u.email}</p>
                    </TableCell>
                    <TableCell className="text-sm">
                      {(byUser.get(u.id) ?? []).length === 0 ? (
                        <span className="text-muted-foreground">Aucune</span>
                      ) : (
                        <ul className="space-y-0.5">
                          {(byUser.get(u.id) ?? []).map((m) => (
                            <li key={m.orgId}>
                              <Link href={`/admin/organisations/${m.orgId}`} className="hover:underline">
                                {m.org}
                              </Link>{" "}
                              <span className="text-muted-foreground">· {ROLE_LABELS[m.role]}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm">{formatDate(u.createdAt)}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm">
                      {lastLogin ? formatRelative(lastLogin) : <span className="text-muted-foreground">Jamais</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(u.signInCount)}</TableCell>
                    <TableCell>
                      {u.status === "suspendu" ? (
                        <Badge variant="blocking">Suspendu</Badge>
                      ) : !u.emailConfirmedAt ? (
                        <Badge variant="major">Non confirmé</Badge>
                      ) : (
                        <Badge variant="success">Actif</Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <UserActions
                        userId={u.id}
                        label={u.fullName || u.email}
                        suspended={u.status === "suspendu"}
                        confirmed={Boolean(u.emailConfirmedAt)}
                        self={u.id === me.id}
                      />
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Invitations en attente</CardTitle>
          <CardDescription>Personnes invitées qui n&apos;ont pas encore rejoint leur organisation. « Renvoyer » prolonge le lien de 7 jours.</CardDescription>
        </CardHeader>
        <CardContent className="mt-3">
          {(invitations ?? []).length === 0 ? (
            <EmptyState icon={MailIcon} title="Aucune invitation en attente" className="py-10" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>E-mail</TableHead>
                  <TableHead>Organisation</TableHead>
                  <TableHead>Rôle</TableHead>
                  <TableHead>Expiration</TableHead>
                  <TableHead className="w-28" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {(invitations ?? []).map((i) => (
                  <TableRow key={i.id}>
                    <TableCell>{i.email}</TableCell>
                    <TableCell>{orgs.get(i.organization_id)?.name ?? "—"}</TableCell>
                    <TableCell>{ROLE_LABELS[i.role as Role] ?? i.role}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {isPast(i.expires_at) ? <Badge variant="major">Expirée</Badge> : formatDate(i.expires_at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <ResendInvitationButton invitationId={i.id} />
                    </TableCell>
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

export default function AdminUsersPage(props: PageProps<"/admin/utilisateurs">) {
  return (
    <Suspense fallback={<AdminSkeleton cards={0} rows={10} />}>
      <UsersContent searchParams={props.searchParams} />
    </Suspense>
  )
}
