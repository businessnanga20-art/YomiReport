"use client"

import { useMemo, useState, useTransition } from "react"
import { GitCompareArrowsIcon, Loader2Icon } from "lucide-react"

import { type CompareMode, type CompareOutcome, compareAction } from "@/app/(app)/projets/[projectId]/indicateurs/actions"
import { ResultTable } from "@/components/analysis/analysis-chart"
import { Field, FormAlert } from "@/components/forms/field"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { formatDiff, formatIndicatorValue } from "./format"
import { Trend } from "./indicator-card"

export type CompareDataset = { id: string; name: string; dateColumns: string[]; currentVersionId: string }
export type CompareItem = { kind: "indicator" | "widget"; id: string; name: string; dataset_id: string; scalar: boolean }
export type CompareVersion = { id: string; dataset_id: string; label: string }

const MODES: { value: CompareMode; label: string }[] = [
  { value: "month", label: "Mois / mois précédent" },
  { value: "quarter", label: "Trimestre / trimestre précédent" },
  { value: "semester", label: "Semestre / semestre précédent" },
  { value: "year", label: "Année / année précédente" },
  { value: "year_over_year", label: "Mois / même mois l'an dernier" },
  { value: "periods", label: "Deux périodes libres" },
  { value: "versions", label: "Deux versions ou fichiers" },
]

/** Comparaisons entre périodes et entre versions / fichiers de même structure (section 7.5). */
export function ComparisonPanel({
  projectId,
  datasets,
  items,
  versions,
  className,
}: {
  projectId: string
  datasets: CompareDataset[]
  items: CompareItem[]
  versions: CompareVersion[]
  className?: string
}) {
  const usable = datasets.filter((d) => items.some((i) => i.dataset_id === d.id))
  const [datasetId, setDatasetId] = useState(usable[0]?.id ?? "")
  const dataset = usable.find((d) => d.id === datasetId)
  const [mode, setMode] = useState<CompareMode>(dataset?.dateColumns.length ? "quarter" : "versions")
  const [dateColumn, setDateColumn] = useState(dataset?.dateColumns[0] ?? "")
  const [periodA, setPeriodA] = useState({ start: "", end: "" })
  const [periodB, setPeriodB] = useState({ start: "", end: "" })
  const [versionId, setVersionId] = useState("")
  const scoped = useMemo(() => items.filter((i) => i.dataset_id === datasetId), [items, datasetId])
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const selected = picked ?? new Set(scoped.filter((i) => i.scalar).slice(0, 12).map((i) => i.id))
  const [outcome, setOutcome] = useState<CompareOutcome | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const refVersions = versions.filter((v) => v.id !== dataset?.currentVersionId)

  if (!usable.length) return null

  function run() {
    setError(null)
    start(async () => {
      const res = await compareAction({
        projectId,
        datasetId,
        items: scoped.filter((i) => selected.has(i.id)).map((i) => ({ kind: i.kind, id: i.id })),
        mode,
        dateColumn: dateColumn || null,
        periodA: mode === "periods" ? periodA : null,
        periodB: mode === "periods" ? periodB : null,
        compareVersionId: mode === "versions" ? versionId || null : null,
      })
      if (!res.ok) {
        setError(res.error)
        setOutcome(null)
        return
      }
      setOutcome(res.data ?? null)
    })
  }

  const periodMode = mode !== "versions"
  return (
    <section aria-labelledby="comparaison-titre" className={cn("rounded-xl border bg-card p-5 shadow-soft", className)}>
      <div className="flex items-start gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/40">
          <GitCompareArrowsIcon className="size-4 text-primary" aria-hidden />
        </div>
        <div>
          <h2 id="comparaison-titre" className="text-base font-semibold tracking-tight">
            Comparer deux périodes ou deux versions
          </h2>
          <p className="text-sm text-muted-foreground">Valeur A, valeur B, écart absolu et écart en % pour chaque indicateur.</p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-4">
        {usable.length > 1 && (
          <Field id="cmp-dataset" label="Jeu de données">
            <NativeSelect
              id="cmp-dataset"
              className="[&_select]:h-9"
              value={datasetId}
              onChange={(e) => {
                const d = usable.find((x) => x.id === e.target.value)
                setDatasetId(e.target.value)
                setDateColumn(d?.dateColumns[0] ?? "")
                setPicked(null)
                setOutcome(null)
                setVersionId("")
                if (!d?.dateColumns.length) setMode("versions")
              }}
            >
              {usable.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        <Field id="cmp-mode" label="Comparaison">
          <NativeSelect id="cmp-mode" className="[&_select]:h-9" value={mode} onChange={(e) => setMode(e.target.value as CompareMode)}>
            {MODES.map((m) => (
              <option key={m.value} value={m.value} disabled={m.value !== "versions" && !dataset?.dateColumns.length}>
                {m.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {periodMode && (dataset?.dateColumns.length ?? 0) > 1 && (
          <Field id="cmp-date" label="Colonne de dates">
            <NativeSelect id="cmp-date" className="[&_select]:h-9" value={dateColumn} onChange={(e) => setDateColumn(e.target.value)}>
              {dataset?.dateColumns.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        {mode === "versions" && (
          <Field id="cmp-version" label="Référence (A)" hint="Comparée à la version actuelle (B).">
            <NativeSelect id="cmp-version" className="[&_select]:h-9" value={versionId} onChange={(e) => setVersionId(e.target.value)}>
              <option value="">Choisir une version ou un fichier…</option>
              {refVersions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
      </div>

      {mode === "periods" && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {(
            [
              ["A", periodA, setPeriodA],
              ["B", periodB, setPeriodB],
            ] as const
          ).map(([label, value, setter]) => (
            <fieldset key={label} className="grid grid-cols-2 gap-2 rounded-lg border p-3">
              <legend className="px-1 text-xs font-medium text-muted-foreground">Période {label}</legend>
              <Input type="date" aria-label={`Début de la période ${label}`} className="h-9" value={value.start} onChange={(e) => setter({ ...value, start: e.target.value })} />
              <Input type="date" aria-label={`Fin de la période ${label}`} className="h-9" value={value.end} onChange={(e) => setter({ ...value, end: e.target.value })} />
            </fieldset>
          ))}
        </div>
      )}

      <div className="mt-4">
        <p className="mb-2 text-xs font-medium text-muted-foreground">Éléments comparés</p>
        <div className="flex flex-wrap gap-1.5">
          {scoped.map((i) => {
            const on = selected.has(i.id)
            return (
              <button
                key={i.id}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  const next = new Set(selected)
                  if (on) next.delete(i.id)
                  else next.add(i.id)
                  setPicked(next)
                }}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  on ? "border-primary/40 bg-primary/10 text-foreground" : "text-muted-foreground hover:bg-muted"
                )}
              >
                {i.name}
              </button>
            )
          })}
        </div>
      </div>

      <div className="mt-4 flex justify-end">
        <Button type="button" onClick={run} disabled={pending || selected.size === 0}>
          {pending ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <GitCompareArrowsIcon data-icon="inline-start" />}
          Comparer
        </Button>
      </div>

      <FormAlert message={error} />

      {pending ? (
        <div className="mt-4 space-y-2" aria-busy="true">
          {Array.from({ length: Math.min(4, Math.max(1, selected.size)) }, (_, i) => (
            <Skeleton key={i} className="h-10 rounded-md" />
          ))}
        </div>
      ) : (
        outcome && <CompareTable outcome={outcome} />
      )}
    </section>
  )
}

export function CompareTable({ outcome }: { outcome: CompareOutcome }) {
  const detailed = outcome.rows.filter((r) => r.ok && r.result)
  return (
    <div className="mt-4 space-y-4">
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/60">
            <tr className="text-left text-muted-foreground">
              <th scope="col" className="px-3 py-2 font-medium">
                Indicateur
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                A · {outcome.labelA}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                B · {outcome.labelB}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Écart
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Écart en %
              </th>
            </tr>
          </thead>
          <tbody>
            {outcome.rows
              .filter((r) => !r.result)
              .map((r) => (
                <tr key={r.key} className="border-t">
                  <th scope="row" className="px-3 py-2 text-left font-medium">
                    {r.name}
                  </th>
                  {r.ok ? (
                    <>
                      <td className="px-3 py-2 text-right tabular-nums">{formatIndicatorValue(r.a, r.format, r.unit)}</td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatIndicatorValue(r.b, r.format, r.unit)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatDiff(r.diff, r.format, r.unit)}</td>
                      <td className="px-3 py-2 text-right">
                        {r.pct === null || r.pct === undefined ? <span className="text-muted-foreground">—</span> : <Trend pct={r.pct} direction={r.direction} />}
                      </td>
                    </>
                  ) : (
                    <td colSpan={4} className="px-3 py-2 text-right text-sm text-severity-blocking">
                      {r.error}
                    </td>
                  )}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {detailed.map((r) => (
        <div key={r.key} className="space-y-2">
          <h3 className="text-sm font-medium">{r.name}</h3>
          <ResultTable result={r.result!} maxRows={50} />
        </div>
      ))}
    </div>
  )
}
