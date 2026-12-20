"use client"

import { useTransition } from "react"
import { LogOutIcon, UserMinusIcon } from "lucide-react"
import { toast } from "sonner"

import { initials } from "@/components/app-shell/shell-context"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { NativeSelect } from "@/components/ui/native-select"
import { formatRelative } from "@/lib/format"
import type { Role } from "@/lib/roles"
import { ROLE_OPTIONS } from "@/lib/validation"
import { changeMemberRoleAction, removeMemberAction } from "./actions"

type Member = {
  userId: string
  fullName: string | null
  email: string
  role: Role
  joinedAt: string
  lastSeenAt: string | null
}

export function MembersCard({
  members,
  currentUserId,
  maxUsers,
}: {
  members: Member[]
  currentUserId: string
  maxUsers: number | null
}) {
  const [pending, startTransition] = useTransition()

  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string } | undefined>) =>
    startTransition(async () => {
      const r = await fn()
      if (!r) return
      if (r.ok) toast.success(r.message ?? "C'est fait.")
      else toast.error(r.error)
    })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Membres</CardTitle>
        <CardDescription>
          {members.length} membre{members.length > 1 ? "s" : ""}
          {maxUsers ? ` (votre formule en prévoit ${maxUsers})` : ""}. Un administrateur gère tout, un analyste
          travaille sur les données, un lecteur consulte seulement.
        </CardDescription>
      </CardHeader>
      <CardContent className="mt-2">
        <ul className="divide-y">
          {members.map((m) => {
            const self = m.userId === currentUserId
            return (
              <li key={m.userId} className="flex flex-wrap items-center gap-3 py-3">
                <Avatar className="size-8">
                  <AvatarFallback className="bg-surface-2 text-xs">{initials(m.fullName || m.email)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {m.fullName || m.email}
                    {self && <Badge variant="outline" className="ml-2 align-middle">Vous</Badge>}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {m.email} · {m.lastSeenAt ? `vu ${formatRelative(m.lastSeenAt)}` : `membre ${formatRelative(m.joinedAt)}`}
                  </p>
                </div>
                <NativeSelect
                  aria-label={`Rôle de ${m.fullName || m.email}`}
                  className="w-40"
                  value={m.role}
                  disabled={pending}
                  onChange={(e) => run(() => changeMemberRoleAction(m.userId, e.target.value))}
                >
                  {ROLE_OPTIONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </NativeSelect>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={pending}
                  aria-label={self ? "Quitter l'organisation" : `Retirer ${m.fullName || m.email}`}
                  title={self ? "Quitter l'organisation" : "Retirer de l'organisation"}
                  onClick={() => {
                    const question = self
                      ? "Quitter cette organisation ? Vous n'aurez plus accès à ses projets."
                      : `Retirer ${m.fullName || m.email} de l'organisation ?`
                    if (window.confirm(question)) run(() => removeMemberAction(m.userId))
                  }}
                >
                  {self ? <LogOutIcon /> : <UserMinusIcon />}
                </Button>
              </li>
            )
          })}
        </ul>
      </CardContent>
    </Card>
  )
}
