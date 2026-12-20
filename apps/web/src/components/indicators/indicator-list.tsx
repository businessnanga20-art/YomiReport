"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Loader2Icon, MoreHorizontalIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { deleteIndicatorAction } from "@/app/(app)/projets/[projectId]/indicateurs/actions"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { type IndicatorComputed, IndicatorCard, type IndicatorView } from "./indicator-card"
import { type DatasetOption, type EditableIndicator, IndicatorEditorDialog } from "./indicator-editor"

export type IndicatorListItem = { view: IndicatorView; editable: EditableIndicator }

export function NewIndicatorButton({ projectId, datasets, defaultCurrency }: { projectId: string; datasets: DatasetOption[]; defaultCurrency?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button className="h-9" onClick={() => setOpen(true)} disabled={!datasets.length}>
        <PlusIcon data-icon="inline-start" />
        Indicateur personnalisé
      </Button>
      <IndicatorEditorDialog open={open} onOpenChange={setOpen} projectId={projectId} datasets={datasets} defaultCurrency={defaultCurrency} />
    </>
  )
}

export function IndicatorList({
  projectId,
  items,
  values,
  datasets,
  editable,
  defaultCurrency,
}: {
  projectId: string
  items: IndicatorListItem[]
  values: Record<string, IndicatorComputed>
  datasets: DatasetOption[]
  editable: boolean
  defaultCurrency?: string
}) {
  const router = useRouter()
  const [editing, setEditing] = useState<EditableIndicator | null>(null)
  const [deleting, setDeleting] = useState<IndicatorView | null>(null)
  const [pending, start] = useTransition()

  function confirmDelete() {
    if (!deleting) return
    start(async () => {
      const res = await deleteIndicatorAction(projectId, deleting.id)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success(res.message ?? "Indicateur supprimé.")
      setDeleting(null)
      router.refresh()
    })
  }

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {items.map(({ view, editable: ed }) => (
          <IndicatorCard
            key={view.id}
            indicator={view}
            computed={values[view.id]}
            actions={
              editable && (
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="-mt-1 -mr-1 shrink-0" aria-label={`Actions de l'indicateur ${view.name}`} />}>
                    <MoreHorizontalIcon />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem onClick={() => setEditing(ed)}>
                      <PencilIcon />
                      Modifier
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onClick={() => setDeleting(view)}>
                      <Trash2Icon />
                      Supprimer…
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )
            }
          />
        ))}
      </div>

      <IndicatorEditorDialog
        open={Boolean(editing)}
        onOpenChange={(o) => !o && setEditing(null)}
        projectId={projectId}
        datasets={datasets}
        initial={editing}
        defaultCurrency={defaultCurrency}
      />

      <Dialog open={Boolean(deleting)} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Supprimer l&apos;indicateur ?</DialogTitle>
            <DialogDescription>
              « {deleting?.name} » sera retiré de la liste. Les éléments de tableaux de bord déjà créés à partir de cet indicateur sont conservés.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)} disabled={pending}>
              Annuler
            </Button>
            <Button variant="destructive" onClick={confirmDelete} disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              Supprimer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
