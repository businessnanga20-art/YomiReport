"use client"

import { Field } from "@/components/forms/field"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { RELATIVE_PERIODS, type ReportPeriod } from "./types"

export type PeriodValue = {
  mode: "all" | "relative" | "custom"
  column: string
  relative: string
  start: string
  end: string
}

export function periodToValue(period: ReportPeriod | null | undefined, dateColumns: string[]): PeriodValue {
  return {
    mode: !period?.column ? "all" : period.relative ? "relative" : "custom",
    column: period?.column ?? dateColumns[0] ?? "",
    relative: period?.relative ?? "last_month",
    start: period?.start ?? "",
    end: period?.end ?? "",
  }
}

export function valueToPeriod(v: PeriodValue): ReportPeriod | null {
  if (v.mode === "all" || !v.column) return null
  if (v.mode === "relative") return { column: v.column, relative: v.relative || "last_month", start: null, end: null }
  return { column: v.column, start: v.start || null, end: v.end || null, relative: null }
}

/** Erreur de saisie de la période, ou null. */
export function periodError(v: PeriodValue): string | null {
  if (v.mode === "all") return null
  if (!v.column) return "Choisissez la colonne de dates."
  if (v.mode === "custom") {
    if (!v.start && !v.end) return "Indiquez au moins une date de début ou de fin."
    if (v.start && v.end && v.start > v.end) return "La date de début est après la date de fin."
  }
  return null
}

/** Choix de la période : toutes les dates, période relative ou dates précises. */
export function PeriodFields({
  idPrefix,
  value,
  onChange,
  dateColumns,
  error,
}: {
  idPrefix: string
  value: PeriodValue
  onChange: (v: PeriodValue) => void
  dateColumns: string[]
  error?: string | null
}) {
  const set = (patch: Partial<PeriodValue>) => onChange({ ...value, ...patch })
  const noDates = dateColumns.length === 0
  return (
    <fieldset className="grid gap-3 rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">Période</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`${idPrefix}-mode`} label="Période analysée">
          <NativeSelect
            id={`${idPrefix}-mode`}
            value={value.mode}
            onChange={(e) => set({ mode: e.target.value as PeriodValue["mode"] })}
            disabled={noDates}
          >
            <option value="all">Toutes les dates</option>
            <option value="relative">Période glissante</option>
            <option value="custom">Dates précises</option>
          </NativeSelect>
        </Field>
        {value.mode !== "all" && (
          <Field id={`${idPrefix}-column`} label="Colonne de dates">
            <NativeSelect id={`${idPrefix}-column`} value={value.column} onChange={(e) => set({ column: e.target.value })}>
              {dateColumns.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
      </div>
      {value.mode === "relative" && (
        <Field id={`${idPrefix}-relative`} label="Période glissante" hint="Calculée à partir de la dernière date présente dans les données.">
          <NativeSelect id={`${idPrefix}-relative`} value={value.relative} onChange={(e) => set({ relative: e.target.value })}>
            {RELATIVE_PERIODS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}
      {value.mode === "custom" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id={`${idPrefix}-start`} label="Du">
            <Input id={`${idPrefix}-start`} type="date" className="h-9" value={value.start} onChange={(e) => set({ start: e.target.value })} />
          </Field>
          <Field id={`${idPrefix}-end`} label="Au">
            <Input id={`${idPrefix}-end`} type="date" className="h-9" value={value.end} onChange={(e) => set({ end: e.target.value })} />
          </Field>
        </div>
      )}
      {noDates && <p className="text-[12.5px] text-muted-foreground">Ce jeu de données ne contient pas de colonne de dates reconnue.</p>}
      {error && (
        <p role="alert" className="text-[12.5px] text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  )
}
