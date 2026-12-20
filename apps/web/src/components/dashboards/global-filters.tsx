"use client"

import { CalendarIcon, FilterIcon, Loader2Icon, XIcon } from "lucide-react"

import { RELATIVE_PERIODS } from "@/components/indicators/plan-builder"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { cn } from "@/lib/utils"
import type { FilterOptions, FilterState } from "./types"

const nf = new Intl.NumberFormat("fr-FR")

/** Filtres globaux : période + catégories. Tous les éléments du tableau de bord y réagissent. */
export function GlobalFilters({
  options,
  value,
  onChange,
  pending,
  className,
}: {
  options: FilterOptions
  value: FilterState
  onChange: (next: FilterState) => void
  pending?: boolean
  className?: string
}) {
  if (!options.dateColumn && !options.columns.length) return null
  const periodKey = value.period?.relative ?? (value.period && (value.period.start || value.period.end) ? "custom" : "")
  const active = Boolean(periodKey) || Object.values(value.values).some(Boolean)
  const min = options.dateBounds?.min ?? undefined
  const max = options.dateBounds?.max ?? undefined

  return (
    <div role="group" aria-label="Filtres du tableau de bord" className={cn("flex flex-wrap items-end gap-2 rounded-xl border bg-card/60 p-3", className)}>
      <span className="inline-flex h-8 items-center gap-1.5 pr-1 text-xs font-medium text-muted-foreground">
        {pending ? <Loader2Icon className="size-3.5 animate-spin" aria-hidden /> : <FilterIcon className="size-3.5" aria-hidden />}
        Filtres
      </span>
      {options.dateColumn && (
        <label className="grid gap-1">
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <CalendarIcon className="size-3" aria-hidden />
            Période ({options.dateColumn})
          </span>
          <NativeSelect
            className="w-52 [&_select]:h-8"
            value={periodKey}
            onChange={(e) => {
              const v = e.target.value
              if (!v) onChange({ ...value, period: null })
              else if (v === "custom") onChange({ ...value, period: { start: min ?? null, end: max ?? null } })
              else onChange({ ...value, period: { relative: v } })
            }}
          >
            <option value="">Toute la période</option>
            {RELATIVE_PERIODS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
            <option value="custom">Dates personnalisées…</option>
          </NativeSelect>
        </label>
      )}
      {periodKey === "custom" && (
        <div className="flex items-end gap-1.5">
          <label className="grid gap-1">
            <span className="text-[11px] text-muted-foreground">Du</span>
            <Input
              type="date"
              className="h-8 w-38"
              min={min}
              max={max}
              value={value.period?.start ?? ""}
              onChange={(e) => onChange({ ...value, period: { start: e.target.value || null, end: value.period?.end ?? null } })}
            />
          </label>
          <label className="grid gap-1">
            <span className="text-[11px] text-muted-foreground">Au</span>
            <Input
              type="date"
              className="h-8 w-38"
              min={min}
              max={max}
              value={value.period?.end ?? ""}
              onChange={(e) => onChange({ ...value, period: { start: value.period?.start ?? null, end: e.target.value || null } })}
            />
          </label>
        </div>
      )}
      {options.columns.map((c) => (
        <label key={c.column} className="grid gap-1">
          <span className="max-w-44 truncate text-[11px] text-muted-foreground">{c.column}</span>
          <NativeSelect
            className="w-44 [&_select]:h-8"
            value={value.values[c.column] ?? ""}
            onChange={(e) => onChange({ ...value, values: { ...value.values, [c.column]: e.target.value } })}
          >
            <option value="">Toutes les valeurs</option>
            {c.values.map((v) => (
              <option key={v.value} value={v.value}>
                {v.value} ({nf.format(v.count)})
              </option>
            ))}
          </NativeSelect>
        </label>
      ))}
      {active && (
        <Button type="button" variant="ghost" size="sm" className="h-8" onClick={() => onChange({ period: null, values: {} })}>
          <XIcon data-icon="inline-start" />
          Réinitialiser
        </Button>
      )}
    </div>
  )
}
