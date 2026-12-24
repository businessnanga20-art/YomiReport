"use client"

import { useCallback, useEffect, useState, useTransition } from "react"
import { RotateCcwIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import {
  type DashboardVersion,
  deleteDashboardVersionAction,
  listDashboardVersionsAction,
  restoreDashboardVersionAction,
  saveDashboardVersionAction,
} from "@/app/(app)/projets/[projectId]/tableaux-de-bord/version-actions"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import type { ActionResult } from "@/lib/action-result"
import { formatDateTime } from "@/lib/format"

export function VersionsDialog({ dashboardId, open, onOpenChange }: { dashboardId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Versions du tableau de bord</DialogTitle>
          <DialogDescription>Enregistrez l&apos;état actuel avant de le modifier : vous pourrez y revenir en un clic.</DialogDescription>
        </DialogHeader>
        {open && <Versions dashboardId={dashboardId} />}
      </DialogContent>
    </Dialog>
  )
}

function Versions({ dashboardId }: { dashboardId: string }) {
  const [versions, setVersions] = useState<DashboardVersion[] | null>(null)
  const [label, setLabel] = useState("")
  const [pending, start] = useTransition()
  const load = useCallback(
    () => listDashboardVersionsAction(dashboardId).then((res) => (res.ok ? setVersions(res.data!) : (toast.error(res.error), setVersions([])))),
    [dashboardId]
  )
  useEffect(() => void load(), [load])

  const act = (fn: () => Promise<ActionResult>, after?: () => void) =>
    start(async () => {
      const res = await fn()
      if (!res.ok) return void toast.error(res.error)
      toast.success(res.message)
      after?.()
      await load()
    })

  return (
    <div className="space-y-4">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          act(() => saveDashboardVersionAction(dashboardId, label), () => setLabel(""))
        }}
      >
        <Input className="h-9" aria-label="Nom de la version" placeholder="Ex. Avant la réunion de janvier" maxLength={200} value={label} onChange={(e) => setLabel(e.target.value)} />
        <Button type="submit" className="h-9" disabled={pending || !label.trim()}>
          Enregistrer
        </Button>
      </form>
      {!versions ? (
        <p className="text-sm text-muted-foreground">Chargement…</p>
      ) : versions.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucune version enregistrée.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {versions.map((v) => (
            <li key={v.id} className="flex items-center gap-2 p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{v.label}</p>
                <p className="text-xs text-muted-foreground">
                  {formatDateTime(v.createdAt)} · {v.widgets} élément{v.widgets > 1 ? "s" : ""}
                </p>
              </div>
              <Button variant="outline" size="sm" disabled={pending} onClick={() => act(() => restoreDashboardVersionAction(dashboardId, v.id), () => window.location.reload())}>
                <RotateCcwIcon data-icon="inline-start" />
                Restaurer
              </Button>
              <Button variant="ghost" size="icon-sm" disabled={pending} aria-label={`Supprimer la version ${v.label}`} onClick={() => window.confirm("Supprimer cette version ?") && act(() => deleteDashboardVersionAction(dashboardId, v.id))}>
                <Trash2Icon />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
