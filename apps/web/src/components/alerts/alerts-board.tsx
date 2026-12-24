"use client"

import { useState, useTransition } from "react"
import { BellIcon, BellPlusIcon, CheckCheckIcon, Loader2Icon, MoreHorizontalIcon, PauseIcon, PencilIcon, PlayIcon, RefreshCwIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { checkAlertsNowAction, deleteAlertAction, markAlertsReadAction, toggleAlertAction } from "@/app/(app)/projets/[projectId]/alertes/actions"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { EmptyState } from "@/components/ui/empty-state"
import type { ActionResult } from "@/lib/action-result"
import { formatDateTime, formatRelative } from "@/lib/format"
import { cn } from "@/lib/utils"
import { AlertDialog } from "./alert-dialog"
import { type AlertIndicator, type AlertRecord, type AlertState, STATE_LABELS, describeRule } from "./types"

const STATE_BADGE: Record<AlertState, "outline" | "success" | "blocking" | "major"> = {
  en_attente: "outline",
  normale: "success",
  declenchee: "blocking",
  sans_donnees: "outline",
  erreur: "major",
}

export type AlertEvent = { id: string; alertName: string; message: string; createdAt: string; unread: boolean }

export function AlertsBoard({
  projectId,
  alerts,
  events,
  indicators,
  editable,
  checking,
}: {
  projectId: string
  alerts: AlertRecord[]
  events: AlertEvent[]
  indicators: AlertIndicator[]
  editable: boolean
  checking: boolean
}) {
  const [dialog, setDialog] = useState<{ alert: AlertRecord | null } | null>(null)
  const [removing, setRemoving] = useState<AlertRecord | null>(null)
  const [pending, start] = useTransition()
  const byId = new Map(indicators.map((i) => [i.id, i]))
  const unread = events.some((e) => e.unread)

  const act = (fn: () => Promise<ActionResult>, done?: () => void) =>
    start(async () => {
      const res = await fn()
      if (!res.ok) toast.error(res.error)
      else {
        if (res.message) toast.success(res.message)
        done?.()
      }
    })

  const create = (
    <Button className="h-9" onClick={() => setDialog({ alert: null })}>
      <BellPlusIcon data-icon="inline-start" />
      Nouvelle alerte
    </Button>
  )

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className="text-lg font-semibold tracking-tight">Alertes</h2>
          <p className="text-sm text-muted-foreground">
            YomiReport surveille vos indicateurs à chaque mise à jour des données et une fois par jour. Les alertes déclenchées s&apos;affichent ici et sur l&apos;onglet.
          </p>
        </div>
        {editable && alerts.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="h-9" disabled={pending || checking} onClick={() => act(() => checkAlertsNowAction(projectId))}>
              {checking ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
              {checking ? "Contrôle en cours…" : "Contrôler maintenant"}
            </Button>
            {indicators.length > 0 && create}
          </div>
        )}
      </div>

      {alerts.length === 0 ? (
        <EmptyState
          icon={BellIcon}
          title="Aucune alerte"
          description={editable ? "Soyez prévenu dès qu'un indicateur passe sous un seuil, varie fortement ou ne reçoit plus de données." : "Aucune alerte n'a encore été définie dans ce projet."}
          action={editable && create}
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {alerts.map((a) => (
            <li key={a.id} className={cn("rounded-xl border bg-card p-5 shadow-soft", !a.active && "opacity-70")}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate font-semibold tracking-tight">{a.name}</h3>
                  <p className="mt-0.5 text-sm text-muted-foreground">{describeRule(a, byId.get(a.indicatorId))}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Badge variant={a.active ? STATE_BADGE[a.state] : "outline"}>{a.active ? STATE_LABELS[a.state] : "En pause"}</Badge>
                  {editable && (
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Actions de l'alerte ${a.name}`} />}>
                        <MoreHorizontalIcon />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        <DropdownMenuItem onClick={() => setDialog({ alert: a })}>
                          <PencilIcon />
                          Modifier
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => act(() => toggleAlertAction(projectId, a.id, !a.active))}>
                          {a.active ? <PauseIcon /> : <PlayIcon />}
                          {a.active ? "Mettre en pause" : "Réactiver"}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onClick={() => setRemoving(a)}>
                          <Trash2Icon />
                          Supprimer…
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </div>
              {a.lastMessage && <p className="mt-3 text-sm">{a.lastMessage}</p>}
              {a.lastCheckedAt && <p className="mt-2 text-xs text-muted-foreground">Contrôlée {formatRelative(a.lastCheckedAt)}</p>}
            </li>
          ))}
        </ul>
      )}

      {events.length > 0 && (
        <section aria-labelledby="alert-history" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="alert-history" className="font-semibold tracking-tight">
              Déclenchements
            </h3>
            {editable && unread && (
              <Button variant="ghost" size="sm" disabled={pending} onClick={() => act(() => markAlertsReadAction(projectId))}>
                <CheckCheckIcon data-icon="inline-start" />
                Tout marquer comme lu
              </Button>
            )}
          </div>
          <ol className="divide-y rounded-xl border bg-card">
            {events.map((e) => (
              <li key={e.id} className="flex items-start gap-3 px-4 py-3">
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", e.unread ? "bg-severity-blocking" : "bg-muted-foreground/30")} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className={cn("text-sm", e.unread && "font-medium")}>
                    {e.unread && <span className="sr-only">Non lue : </span>}
                    {e.message}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {e.alertName} · {formatDateTime(e.createdAt)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {dialog && <AlertDialog projectId={projectId} indicators={indicators} alert={dialog.alert} open onOpenChange={(o) => !o && setDialog(null)} />}
      <Dialog open={Boolean(removing)} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Supprimer cette alerte ?</DialogTitle>
            <DialogDescription>« {removing?.name} » et son historique de déclenchements seront supprimés définitivement.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)} disabled={pending}>
              Annuler
            </Button>
            <Button variant="destructive" disabled={pending} onClick={() => removing && act(() => deleteAlertAction(projectId, removing.id), () => setRemoving(null))}>
              Supprimer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
