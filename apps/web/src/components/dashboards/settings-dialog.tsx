"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Loader2Icon, SlidersHorizontalIcon } from "lucide-react"
import { toast } from "sonner"

import { updateDashboardSettingsAction } from "@/app/(app)/projets/[projectId]/tableaux-de-bord/actions"
import { Field, FormAlert } from "@/components/forms/field"
import type { DatasetOption } from "@/components/indicators/indicator-editor"
import { isCategoryColumn, isDateColumn } from "@/components/indicators/plan-builder"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { NativeSelect } from "@/components/ui/native-select"

export type SettingsValue = { dataset_id: string | null; date_column: string | null; filter_columns: string[] }

/** Choix des filtres globaux proposés (colonne de dates et colonnes catégorielles). */
export function SettingsDialog({ dashboardId, datasets, value }: { dashboardId: string; datasets: DatasetOption[]; value: SettingsValue }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [datasetId, setDatasetId] = useState(value.dataset_id ?? datasets[0]?.id ?? "")
  const [dateColumn, setDateColumn] = useState(value.date_column ?? "")
  const [columns, setColumns] = useState<string[]>(value.filter_columns)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const meta = datasets.find((d) => d.id === datasetId)?.columns ?? []
  const dates = meta.filter(isDateColumn)
  const cats = meta.filter(isCategoryColumn)

  function save() {
    setError(null)
    start(async () => {
      const res = await updateDashboardSettingsAction(dashboardId, { dataset_id: datasetId || null, date_column: dateColumn || null, filter_columns: columns })
      if (!res.ok) {
        setError(res.error)
        return
      }
      toast.success(res.message ?? "Filtres enregistrés.")
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" className="h-9" />}>
        <SlidersHorizontalIcon data-icon="inline-start" />
        Filtres globaux
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Filtres globaux</DialogTitle>
          <DialogDescription>Choisissez la période et les catégories que les lecteurs pourront filtrer. Tous les éléments du tableau de bord réagissent aux filtres.</DialogDescription>
        </DialogHeader>
        <FormAlert message={error} />
        {datasets.length > 1 && (
          <Field id="set-dataset" label="Jeu de données de référence" hint="Les valeurs proposées dans les filtres viennent de ce jeu.">
            <NativeSelect
              id="set-dataset"
              className="[&_select]:h-9"
              value={datasetId}
              onChange={(e) => {
                setDatasetId(e.target.value)
                setDateColumn("")
                setColumns([])
              }}
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        <Field id="set-date" label="Colonne de dates (filtre de période)">
          <NativeSelect id="set-date" className="[&_select]:h-9" value={dateColumn} onChange={(e) => setDateColumn(e.target.value)}>
            <option value="">Pas de filtre de période</option>
            {dates.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Filtres par catégorie ({columns.length}/8)</legend>
          {cats.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucune colonne catégorielle détectée.</p>
          ) : (
            <div className="grid max-h-60 gap-1 overflow-y-auto rounded-lg border p-2 sm:grid-cols-2">
              {cats.map((c) => {
                const on = columns.includes(c.name)
                return (
                  <label key={c.name} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted/50">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={on}
                      disabled={!on && columns.length >= 8}
                      onChange={(e) => setColumns((cur) => (e.target.checked ? [...cur, c.name] : cur.filter((x) => x !== c.name)))}
                    />
                    <span className="truncate">{c.name}</span>
                  </label>
                )
              })}
            </div>
          )}
        </fieldset>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
            Annuler
          </Button>
          <Button onClick={save} disabled={pending}>
            {pending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
            Enregistrer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
