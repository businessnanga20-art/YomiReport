"use client"

import { useEffect } from "react"
import { toast } from "sonner"
import { z } from "zod"

import { Field, FormAlert } from "@/components/forms/field"
import { SubmitButton } from "@/components/forms/submit-button"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import type { ActionResult } from "@/lib/action-result"
import { useActionForm } from "@/lib/use-action-form"
import { cn } from "@/lib/utils"
import { PeriodFields, type PeriodValue, periodError, periodToValue, valueToPeriod } from "./period-fields"
import {
  type DatasetOption,
  type NamedOption,
  REPORT_KIND_HINTS,
  REPORT_KIND_LABELS,
  REPORT_KINDS,
  type ReportKind,
  type ReportPeriod,
  type ReportSummary,
} from "./types"

const formSchema = z
  .object({
    name: z.string().trim().min(1, "Donnez un nom au rapport.").max(200, "200 caractères au maximum."),
    type: z.enum(REPORT_KINDS),
    dataset_id: z.string(),
    subtitle: z.string().max(200, "200 caractères au maximum."),
    period: z.object({
      mode: z.enum(["all", "relative", "custom"]),
      column: z.string(),
      relative: z.string(),
      start: z.string(),
      end: z.string(),
    }),
    compare_previous: z.boolean(),
    indicator_ids: z.array(z.string()).max(60, "60 indicateurs au maximum."),
    dashboard_id: z.string(),
    include_quality: z.boolean(),
    include_dictionary: z.boolean(),
    include_data: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const p = periodError(v.period as PeriodValue)
    if (p && v.type !== "audit") ctx.addIssue({ code: "custom", path: ["period"], message: p })
    if (v.type === "audit" && !v.dataset_id) ctx.addIssue({ code: "custom", path: ["dataset_id"], message: "Choisissez le jeu de données à auditer." })
  })

type FormValues = z.input<typeof formSchema>

export type ReportPayload = {
  name: string
  type: ReportKind
  dataset_id: string | null
  period: ReportPeriod | null
  compare_previous: boolean
  indicator_ids: string[]
  dashboard_id: string | null
  subtitle: string | null
  include_quality: boolean
  include_dictionary: boolean
  include_data: boolean
}

function defaults(report: ReportSummary | null, datasets: DatasetOption[]): FormValues {
  const c = report?.config ?? {}
  const datasetId = c.dataset_id ?? datasets[0]?.id ?? ""
  const dateColumns = datasets.find((d) => d.id === datasetId)?.dateColumns ?? []
  return {
    name: report?.name ?? "",
    type: report?.type ?? "pdf",
    dataset_id: datasetId,
    subtitle: c.subtitle ?? "",
    period: periodToValue(c.period, dateColumns),
    compare_previous: c.compare_previous !== false,
    indicator_ids: c.indicator_ids ?? [],
    dashboard_id: c.dashboard_id ?? "",
    include_quality: c.include_quality !== false,
    include_dictionary: c.include_dictionary !== false,
    include_data: c.include_data !== false,
  }
}

/** Création / modification d'un rapport : type, source, période, contenu. */
export function ReportFormDialog({
  open,
  onOpenChange,
  report,
  datasets,
  indicators,
  dashboards,
  save,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  report: ReportSummary | null
  datasets: DatasetOption[]
  indicators: NamedOption[]
  dashboards: NamedOption[]
  save: (reportId: string | null, values: ReportPayload) => Promise<ActionResult<{ id: string }>>
}) {
  const { form, onSubmit, pending, formError, setFormError } = useActionForm({
    schema: formSchema,
    defaultValues: defaults(report, datasets),
    action: (v) =>
      save(report?.id ?? null, {
        name: v.name,
        type: v.type,
        dataset_id: v.dataset_id || null,
        period: v.type === "audit" ? null : valueToPeriod(v.period as PeriodValue),
        compare_previous: v.compare_previous,
        indicator_ids: v.type === "audit" ? [] : v.indicator_ids,
        dashboard_id: v.type === "audit" ? null : v.dashboard_id || null,
        subtitle: v.subtitle.trim() || null,
        include_quality: v.include_quality,
        include_dictionary: v.include_dictionary,
        include_data: v.include_data,
      }),
    onSuccess: ({ message }) => {
      if (message) toast.success(message)
      onOpenChange(false)
    },
  })
  const { errors } = form.formState

  useEffect(() => {
    if (open) {
      form.reset(defaults(report, datasets))
      setFormError(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, report?.id])

  const type = form.watch("type")
  const datasetId = form.watch("dataset_id")
  const period = form.watch("period") as PeriodValue
  const selected = form.watch("indicator_ids") ?? []
  const dateColumns = datasets.find((d) => d.id === datasetId)?.dateColumns ?? []
  const itemCount = report?.config.items?.length ?? 0

  const toggleIndicator = (id: string) => {
    const next = selected.includes(id) ? selected.filter((i) => i !== id) : [...selected, id]
    form.setValue("indicator_ids", next, { shouldDirty: true })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{report ? "Modifier le rapport" : "Nouveau rapport"}</DialogTitle>
          <DialogDescription>
            Choisissez le type de rapport, ses données et son contenu. Vous pourrez relire les commentaires avant de générer le fichier.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="space-y-5">
          <FormAlert message={formError} />

          <div role="radiogroup" aria-label="Type de rapport" className="grid gap-2 sm:grid-cols-2">
            {REPORT_KINDS.map((k) => (
              <label
                key={k}
                className={cn(
                  "flex cursor-pointer flex-col gap-1 rounded-lg border p-3 text-sm transition-colors has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
                  type === k ? "border-primary bg-primary/5" : "hover:bg-muted/50"
                )}
              >
                <span className="flex items-center gap-2 font-medium">
                  <input type="radio" value={k} className="size-4 accent-primary" {...form.register("type")} />
                  {REPORT_KIND_LABELS[k]}
                </span>
                <span className="text-xs text-muted-foreground">{REPORT_KIND_HINTS[k]}</span>
              </label>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="report-name" label="Nom du rapport" error={errors.name?.message}>
              <Input id="report-name" className="h-9" placeholder="Rapport mensuel des ventes" aria-invalid={Boolean(errors.name)} {...form.register("name")} />
            </Field>
            <Field id="report-subtitle" label="Sous-titre (facultatif)" error={errors.subtitle?.message}>
              <Input id="report-subtitle" className="h-9" placeholder="Direction commerciale" {...form.register("subtitle")} />
            </Field>
          </div>

          <Field
            id="report-dataset"
            label={type === "audit" ? "Jeu de données audité" : "Jeu de données principal"}
            error={errors.dataset_id?.message}
            hint={datasets.length ? undefined : "Importez d'abord un fichier dans l'onglet Données."}
          >
            <NativeSelect
              id="report-dataset"
              aria-invalid={Boolean(errors.dataset_id)}
              {...form.register("dataset_id", {
                onChange: (e) => {
                  const cols = datasets.find((d) => d.id === e.target.value)?.dateColumns ?? []
                  if (!cols.includes(period.column)) form.setValue("period", { ...period, column: cols[0] ?? "", mode: cols.length ? period.mode : "all" })
                },
              })}
            >
              {type !== "audit" && <option value="">Aucun (analyses ajoutées uniquement)</option>}
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </NativeSelect>
          </Field>

          {type !== "audit" && (
            <>
              <PeriodFields
                idPrefix="report-period"
                value={period}
                onChange={(v) => form.setValue("period", v, { shouldDirty: true, shouldValidate: form.formState.isSubmitted })}
                dateColumns={dateColumns}
                error={(errors.period as { message?: string } | undefined)?.message}
              />
              {period.mode !== "all" && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4 accent-primary" {...form.register("compare_previous")} />
                  Comparer chaque indicateur à la période précédente
                </label>
              )}

              <fieldset className="grid gap-2">
                <legend className="mb-1 text-sm font-medium">Indicateurs clés</legend>
                {indicators.length ? (
                  <div className="grid max-h-48 gap-1 overflow-y-auto rounded-lg border p-2 sm:grid-cols-2">
                    {indicators.map((i) => (
                      <label key={i.id} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted/60">
                        <input type="checkbox" className="size-4 accent-primary" checked={selected.includes(i.id)} onChange={() => toggleIndicator(i.id)} />
                        <span className="truncate">{i.name}</span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="text-[12.5px] text-muted-foreground">Aucun indicateur enregistré dans ce projet. Créez-en depuis l&apos;onglet Indicateurs.</p>
                )}
                {errors.indicator_ids?.message && <p className="text-[12.5px] text-destructive">{errors.indicator_ids.message}</p>}
              </fieldset>

              <Field
                id="report-dashboard"
                label="Tableau de bord à inclure"
                hint={dashboards.length ? "Chaque élément du tableau de bord devient une analyse du rapport." : "Aucun tableau de bord dans ce projet."}
              >
                <NativeSelect id="report-dashboard" disabled={!dashboards.length} {...form.register("dashboard_id")}>
                  <option value="">Aucun</option>
                  {dashboards.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              {itemCount > 0 && (
                <p className="text-[12.5px] text-muted-foreground">
                  {itemCount} analyse{itemCount > 1 ? "s" : ""} ajoutée{itemCount > 1 ? "s" : ""} depuis l&apos;assistant ou un tableau de bord.
                </p>
              )}
            </>
          )}

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Sections</legend>
            {type !== "audit" && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-primary" {...form.register("include_quality")} />
                Qualité des données (score et principales corrections)
              </label>
            )}
            {type !== "presentation" && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-primary" {...form.register("include_dictionary")} />
                Dictionnaire des données en annexe
              </label>
            )}
            {type === "excel" && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-primary" {...form.register("include_data")} />
                Feuille « Données propres »
              </label>
            )}
          </fieldset>

          <DialogFooter>
            <Button type="button" variant="outline" className="h-9" onClick={() => onOpenChange(false)}>
              Annuler
            </Button>
            <SubmitButton pending={pending} className="h-9">
              {report ? "Enregistrer" : "Créer le rapport"}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
