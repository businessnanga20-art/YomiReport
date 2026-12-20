"use client"

import { useState, useTransition } from "react"
import { Loader2Icon, RefreshCwIcon } from "lucide-react"

import { Field, FormAlert } from "@/components/forms/field"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { NativeSelect } from "@/components/ui/native-select"
import { PeriodFields, type PeriodValue, periodError, periodToValue, valueToPeriod } from "./period-fields"
import type { DatasetOption, ReportPeriod, ReportSummary } from "./types"

export type RegenerateOverrides = { usePeriod: boolean; period: ReportPeriod | null; dataset_id: string | null }

/**
 * Regénère un modèle en un clic sur une nouvelle période ou un autre fichier de même structure.
 * Le rapport enregistré n'est pas modifié : seul le nouveau fichier est produit.
 */
export function RegenerateDialog({
  open,
  onOpenChange,
  report,
  datasets,
  onGenerate,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  report: ReportSummary
  datasets: DatasetOption[]
  onGenerate: (overrides: RegenerateOverrides) => Promise<string | null>
}) {
  const initialDataset = report.config.dataset_id ?? datasets[0]?.id ?? ""
  const [datasetId, setDatasetId] = useState(initialDataset)
  const dateColumns = datasets.find((d) => d.id === datasetId)?.dateColumns ?? []
  const [period, setPeriod] = useState<PeriodValue>(periodToValue(report.config.period, dateColumns))
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const submit = () => {
    const problem = report.type === "audit" ? null : periodError(period)
    if (problem) {
      setError(problem)
      return
    }
    startTransition(async () => {
      const err = await onGenerate({
        usePeriod: report.type !== "audit",
        period: report.type === "audit" ? null : valueToPeriod(period),
        dataset_id: datasetId && datasetId !== report.config.dataset_id ? datasetId : null,
      })
      if (err) setError(err)
      else onOpenChange(false)
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Regénérer « {report.name} »</DialogTitle>
          <DialogDescription>
            Produisez le même rapport sur une autre période ou un autre fichier de même structure (mêmes colonnes). Le modèle
            n&apos;est pas modifié.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <FormAlert message={error} />
          <Field id="regen-dataset" label="Fichier (jeu de données)">
            <NativeSelect
              id="regen-dataset"
              value={datasetId}
              onChange={(e) => {
                setDatasetId(e.target.value)
                const cols = datasets.find((d) => d.id === e.target.value)?.dateColumns ?? []
                if (!cols.includes(period.column)) setPeriod({ ...period, column: cols[0] ?? "", mode: cols.length ? period.mode : "all" })
              }}
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                  {d.id === report.config.dataset_id ? " (fichier du modèle)" : ""}
                </option>
              ))}
            </NativeSelect>
          </Field>
          {report.type !== "audit" && (
            <PeriodFields idPrefix="regen-period" value={period} onChange={setPeriod} dateColumns={dateColumns} />
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" className="h-9" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button type="button" className="h-9" onClick={submit} disabled={pending || !datasets.length}>
            {pending ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
            Générer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
