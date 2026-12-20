"use client"

import { useTransition } from "react"
import { Loader2Icon, RefreshCwIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { rerunAuditAction } from "../quality-actions"
import { useWorkspaceJobs } from "../workspace-jobs"

export function RerunAuditButton({
  datasetId,
  variant = "outline",
  label = "Relancer l'audit",
}: {
  datasetId: string
  variant?: "outline" | "default"
  label?: string
}) {
  const { track, busy } = useWorkspaceJobs()
  const [pending, startTransition] = useTransition()
  return (
    <Button
      variant={variant}
      className="h-9"
      disabled={pending || busy}
      onClick={() =>
        startTransition(async () => {
          const res = await rerunAuditAction(datasetId)
          if (!res.ok) {
            toast.error(res.error)
            return
          }
          if (res.data) track(res.data.jobId)
          toast.success("Audit relancé : les résultats s'afficheront dans quelques instants.")
        })
      }
    >
      {pending || busy ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
      {label}
    </Button>
  )
}
