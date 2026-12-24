"use client"

import { useTransition } from "react"
import { Loader2Icon, RotateCcwIcon, Undo2Icon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { restoreVersionAction, undoLastStepAction } from "../quality-actions"

export function VersionAction({ datasetId, version }: { datasetId: string; version?: { id: string; number: number } }) {
  const [pending, start] = useTransition()
  const Icon = pending ? Loader2Icon : version ? RotateCcwIcon : Undo2Icon
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() => {
        const question = version ? `Revenir à la version ${version.number} ? Les autres versions sont conservées.` : "Annuler la dernière série de corrections ? Vous pourrez la rétablir."
        if (!window.confirm(question)) return
        start(async () => {
          const res = version ? await restoreVersionAction(datasetId, version.id) : await undoLastStepAction(datasetId)
          if (res.ok) toast.success(res.message)
          else toast.error(res.error)
        })
      }}
    >
      <Icon className={pending ? "animate-spin" : undefined} data-icon="inline-start" />
      {version ? "Restaurer" : "Annuler la dernière correction"}
    </Button>
  )
}
