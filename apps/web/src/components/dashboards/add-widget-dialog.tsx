"use client"

import { useState, useTransition } from "react"
import { Loader2Icon, PlusIcon } from "lucide-react"
import { toast } from "sonner"

import { addWidgetAction } from "@/app/(app)/projets/[projectId]/tableaux-de-bord/actions"
import { chartGroups } from "@/components/analysis/chart-catalog"
import type { ChartType } from "@/components/analysis/types"
import { Field, FormAlert } from "@/components/forms/field"
import type { IndicatorFormat } from "@/components/indicators/format"
import type { DatasetOption } from "@/components/indicators/indicator-editor"
import { type IndicatorSpec, emptySpec, specError } from "@/components/indicators/plan-builder"
import { SpecFields } from "@/components/indicators/spec-fields"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { cn } from "@/lib/utils"
import type { FilterState, WidgetOutcome, WidgetRecord } from "./types"

export type IndicatorChoice = { id: string; name: string; datasetName: string | null }

export function AddWidgetDialog({
  dashboardId,
  indicators,
  datasets,
  filters,
  onAdded,
}: {
  dashboardId: string
  indicators: IndicatorChoice[]
  datasets: DatasetOption[]
  filters: FilterState
  onAdded: (widget: WidgetRecord, outcome: WidgetOutcome) => void
}) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<"indicator" | "custom">(indicators.length ? "indicator" : "custom")
  const [indicatorId, setIndicatorId] = useState(indicators[0]?.id ?? "")
  const [chart, setChart] = useState<ChartType | "">("")
  const [title, setTitle] = useState("")
  const [datasetId, setDatasetId] = useState(datasets[0]?.id ?? "")
  const [spec, setSpec] = useState<IndicatorSpec>({ ...emptySpec(), measure: "count" })
  const [format, setFormat] = useState<IndicatorFormat>("nombre")
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const columns = datasets.find((d) => d.id === datasetId)?.columns ?? []

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (tab === "custom") {
      if (!title.trim()) return setError("Donnez un titre à l'élément.")
      const err = specError(spec, columns)
      if (err) return setError(err)
    } else if (!indicatorId) {
      return setError("Choisissez un indicateur.")
    }
    start(async () => {
      const res = await addWidgetAction(
        dashboardId,
        tab === "indicator"
          ? { source: "indicator", indicator_id: indicatorId, chart: chart || null }
          : { source: "custom", dataset_id: datasetId, title, spec, format, unit: null },
        filters
      )
      if (!res.ok || !res.data) {
        setError(res.ok ? "L'élément n'a pas pu être ajouté." : res.error)
        return
      }
      onAdded(res.data.widget, res.data.outcome)
      toast.success(res.message ?? "Élément ajouté.")
      setOpen(false)
      setTitle("")
      setSpec({ ...emptySpec(), measure: "count" })
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        setError(null)
      }}
    >
      <DialogTrigger render={<Button className="h-9" />}>
        <PlusIcon data-icon="inline-start" />
        Ajouter un élément
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>Ajouter un élément</DialogTitle>
            <DialogDescription>Affichez un indicateur suivi ou composez un graphique sur mesure, sans code.</DialogDescription>
          </DialogHeader>
          <div role="tablist" aria-label="Source de l'élément" className="inline-flex w-fit rounded-lg border bg-muted/40 p-0.5">
            {(
              [
                ["indicator", "Depuis un indicateur"],
                ["custom", "Élément personnalisé"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={cn("rounded-md px-3 py-1.5 text-sm font-medium transition-colors", tab === key ? "bg-card shadow-soft" : "text-muted-foreground hover:text-foreground")}
              >
                {label}
              </button>
            ))}
          </div>
          <FormAlert message={error} />

          {tab === "indicator" ? (
            indicators.length ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="w-indicator" label="Indicateur">
                  <NativeSelect id="w-indicator" className="[&_select]:h-9" value={indicatorId} onChange={(e) => setIndicatorId(e.target.value)}>
                    {indicators.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}
                        {i.datasetName ? ` — ${i.datasetName}` : ""}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field id="w-chart" label="Affichage">
                  <NativeSelect id="w-chart" className="[&_select]:h-9" value={chart} onChange={(e) => setChart(e.target.value as ChartType | "")}>
                    <option value="">Automatique</option>
                    {chartGroups().map((g) => (
                      <optgroup key={g.group} label={g.group}>
                        {g.options.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </NativeSelect>
                </Field>
              </div>
            ) : (
              <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                Aucun indicateur dans ce projet. Créez-en depuis l&apos;onglet « Indicateurs » ou composez un élément personnalisé.
              </p>
            )
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field id="w-title" label="Titre" className="sm:col-span-2">
                  <Input id="w-title" className="h-9" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. Ventes par région" />
                </Field>
                <Field id="w-format" label="Format">
                  <NativeSelect id="w-format" className="[&_select]:h-9" value={format} onChange={(e) => setFormat(e.target.value as IndicatorFormat)}>
                    <option value="nombre">Nombre</option>
                    <option value="pourcentage">Pourcentage</option>
                    <option value="monnaie">Monnaie</option>
                  </NativeSelect>
                </Field>
              </div>
              {datasets.length > 1 && (
                <Field id="w-dataset" label="Jeu de données">
                  <NativeSelect
                    id="w-dataset"
                    className="[&_select]:h-9"
                    value={datasetId}
                    onChange={(e) => {
                      setDatasetId(e.target.value)
                      setSpec({ ...emptySpec(), measure: "count" })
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
              <SpecFields idPrefix="w" columns={columns} spec={spec} onChange={setSpec} showChart />
            </>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Annuler
            </Button>
            <Button type="submit" disabled={pending || (tab === "indicator" && !indicators.length) || (tab === "custom" && !datasets.length)}>
              {pending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              Ajouter
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
