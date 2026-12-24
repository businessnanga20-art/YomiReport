"use client"

import { Field } from "@/components/forms/field"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { cn } from "@/lib/utils"
import { chartGroups } from "@/components/analysis/chart-catalog"
import {
  BUCKETS,
  CHART_OPTIONS,
  CONDITION_OPS,
  type ColumnMeta,
  type Condition,
  type IndicatorSpec,
  MEASURES,
  NO_VALUE_OPS,
  PART_AGGS,
  RELATIVE_PERIODS,
  extraColumns,
  isCategoryColumn,
  isDateColumn,
  isNumericColumn,
} from "./plan-builder"

/** Champs de l'éditeur guidé (mesure, filtre, désagrégation, période) — sans code. */

function ColumnSelect({
  id,
  columns,
  value,
  onChange,
  placeholder = "Choisir une colonne…",
  allowEmpty,
  emptyLabel = "Aucune",
}: {
  id: string
  columns: ColumnMeta[]
  value: string | null | undefined
  onChange: (v: string | null) => void
  placeholder?: string
  allowEmpty?: boolean
  emptyLabel?: string
}) {
  return (
    <NativeSelect id={id} className="[&_select]:h-9" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{allowEmpty ? emptyLabel : placeholder}</option>
      {columns.map((c) => (
        <option key={c.name} value={c.name}>
          {c.name}
        </option>
      ))}
    </NativeSelect>
  )
}

export function ConditionRow({
  idPrefix,
  columns,
  value,
  onChange,
}: {
  idPrefix: string
  columns: ColumnMeta[]
  value: Condition | null | undefined
  onChange: (c: Condition) => void
}) {
  const c: Condition = value ?? { column: "", op: "eq", value: "" }
  return (
    <div className="grid gap-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]">
      <ColumnSelect id={`${idPrefix}-col`} columns={columns} value={c.column} onChange={(v) => onChange({ ...c, column: v ?? "" })} />
      <NativeSelect
        aria-label="Opérateur"
        className="[&_select]:h-9"
        value={c.op}
        onChange={(e) => onChange({ ...c, op: e.target.value as Condition["op"] })}
      >
        {CONDITION_OPS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </NativeSelect>
      {!NO_VALUE_OPS.has(c.op) ? (
        <Input aria-label="Valeur" className="h-9" placeholder="Valeur (ex. F, Conakry, 100)" value={c.value} onChange={(e) => onChange({ ...c, value: e.target.value })} />
      ) : (
        <span aria-hidden />
      )}
    </div>
  )
}

function PartFields({
  idPrefix,
  label,
  columns,
  numeric,
  value,
  onChange,
}: {
  idPrefix: string
  label: string
  columns: ColumnMeta[]
  numeric: ColumnMeta[]
  value: IndicatorSpec["numerator"]
  onChange: (v: NonNullable<IndicatorSpec["numerator"]>) => void
}) {
  const p = value ?? { agg: "sum" as const, column: null, condition: null }
  const cols = p.agg === "sum" || p.agg === "mean" ? numeric : columns
  return (
    <fieldset className="space-y-2 rounded-lg border p-3">
      <legend className="px-1 text-xs font-medium text-muted-foreground">{label}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        <NativeSelect aria-label={`Calcul de ${label}`} className="[&_select]:h-9" value={p.agg} onChange={(e) => onChange({ ...p, agg: e.target.value as typeof p.agg })}>
          {PART_AGGS.map((a) => (
            <option key={a.value} value={a.value}>
              {a.label}
            </option>
          ))}
        </NativeSelect>
        {p.agg !== "count" && <ColumnSelect id={`${idPrefix}-col`} columns={cols} value={p.column} onChange={(v) => onChange({ ...p, column: v })} />}
      </div>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <input
          type="checkbox"
          className="size-3.5 accent-primary"
          checked={Boolean(p.condition)}
          onChange={(e) => onChange({ ...p, condition: e.target.checked ? { column: "", op: "eq", value: "" } : null })}
        />
        Seulement les lignes qui respectent une condition
      </label>
      {p.condition && <ConditionRow idPrefix={`${idPrefix}-cond`} columns={columns} value={p.condition} onChange={(c) => onChange({ ...p, condition: c })} />}
    </fieldset>
  )
}

export function SpecFields({
  idPrefix,
  columns,
  spec,
  onChange,
  showChart,
}: {
  idPrefix: string
  columns: ColumnMeta[]
  spec: IndicatorSpec
  onChange: (s: IndicatorSpec) => void
  showChart?: boolean
}) {
  const numeric = columns.filter(isNumericColumn)
  const numericOrAll = numeric.length ? numeric : columns
  const dates = columns.filter(isDateColumn)
  const groupable = columns.filter((c) => isCategoryColumn(c) || isDateColumn(c))
  const set = (patch: Partial<IndicatorSpec>) => onChange({ ...spec, ...patch })
  const measure = MEASURES.find((m) => m.value === spec.measure)
  const groupMeta = columns.find((c) => c.name === spec.group_by)

  return (
    <div className="space-y-4">
      <Field id={`${idPrefix}-measure`} label="Mesure" hint={measure?.hint}>
        <NativeSelect
          id={`${idPrefix}-measure`}
          className="[&_select]:h-9"
          value={spec.measure}
          onChange={(e) => set({ measure: e.target.value as IndicatorSpec["measure"] })}
        >
          {MEASURES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </NativeSelect>
      </Field>

      {(spec.measure === "sum" || spec.measure === "mean") && (
        <Field id={`${idPrefix}-column`} label="Colonne numérique">
          <ColumnSelect id={`${idPrefix}-column`} columns={numericOrAll} value={spec.column} onChange={(v) => set({ column: v })} />
        </Field>
      )}
      {spec.measure === "count_distinct" && (
        <Field id={`${idPrefix}-column`} label="Colonne dont compter les valeurs différentes">
          <ColumnSelect id={`${idPrefix}-column`} columns={columns} value={spec.column} onChange={(v) => set({ column: v })} />
        </Field>
      )}
      {spec.measure === "share" && (
        <div className="space-y-3">
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">Part des lignes où…</span>
            <ConditionRow idPrefix={`${idPrefix}-share`} columns={columns} value={spec.condition} onChange={(c) => set({ condition: c })} />
          </div>
          <Field id={`${idPrefix}-weight`} label="Pondérer par (facultatif)" hint="Ex. part du chiffre d'affaires plutôt que part du nombre de lignes.">
            <ColumnSelect id={`${idPrefix}-weight`} columns={numeric} value={spec.column} onChange={(v) => set({ column: v })} allowEmpty emptyLabel="Nombre de lignes" />
          </Field>
        </div>
      )}
      {spec.measure === "ratio" && (
        <div className="grid gap-3 md:grid-cols-2">
          <PartFields idPrefix={`${idPrefix}-num`} label="Mesure A (numérateur)" columns={columns} numeric={numericOrAll} value={spec.numerator} onChange={(v) => set({ numerator: v })} />
          <PartFields idPrefix={`${idPrefix}-den`} label="Mesure B (dénominateur)" columns={columns} numeric={numericOrAll} value={spec.denominator} onChange={(v) => set({ denominator: v })} />
        </div>
      )}

      <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={Boolean(spec.filter)}
            onChange={(e) => set({ filter: e.target.checked ? { column: "", op: "eq", value: "" } : null })}
          />
          Filtrer les données (facultatif)
        </label>
        {spec.filter && <ConditionRow idPrefix={`${idPrefix}-filter`} columns={columns} value={spec.filter} onChange={(c) => set({ filter: c })} />}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${idPrefix}-group`} label="Désagrégation (facultatif)" hint="Détail par catégorie (sexe, région…) ou par période.">
          <ColumnSelect
            id={`${idPrefix}-group`}
            columns={groupable}
            value={spec.group_by}
            onChange={(v) => set({ group_by: v, group_by2: v ? spec.group_by2 : null, group_bucket: v && dates.some((d) => d.name === v) ? spec.group_bucket ?? "month" : null })}
            allowEmpty
            emptyLabel="Aucune (une seule valeur)"
          />
        </Field>
        {groupMeta && isDateColumn(groupMeta) && (
          <Field id={`${idPrefix}-bucket`} label="Découpage">
            <NativeSelect
              id={`${idPrefix}-bucket`}
              className="[&_select]:h-9"
              value={spec.group_bucket ?? "month"}
              onChange={(e) => set({ group_bucket: e.target.value as IndicatorSpec["group_bucket"] })}
            >
              {BUCKETS.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        {spec.group_by && showChart && (
          <Field id={`${idPrefix}-group2`} label="Second détail (facultatif)" hint="Une série par valeur, ou les colonnes d'une carte de chaleur.">
            <ColumnSelect
              id={`${idPrefix}-group2`}
              columns={groupable.filter((c) => c.name !== spec.group_by)}
              value={spec.group_by2}
              onChange={(v) => set({ group_by2: v })}
              allowEmpty
            />
          </Field>
        )}
        {(["column2", "column3", "column4"] as const).slice(0, extraColumns(spec.chart)).map((key, i) => (
          <Field key={key} id={`${idPrefix}-${key}`} label={spec.chart === "stock" ? ["Plus haut", "Plus bas", "Clôture"][i] : i ? "Taille des bulles" : "Seconde colonne numérique"}>
            <ColumnSelect id={`${idPrefix}-${key}`} columns={numericOrAll.filter((c) => c.name !== spec.column)} value={spec[key]} onChange={(v) => set({ [key]: v })} />
          </Field>
        ))}
      </div>

      <div className={cn("grid gap-4 sm:grid-cols-2", !dates.length && "opacity-60")}>
        <Field id={`${idPrefix}-period-col`} label="Période (facultatif)" hint={dates.length ? "Permet d'afficher la variation vs période précédente." : "Aucune colonne de dates détectée."}>
          <ColumnSelect
            id={`${idPrefix}-period-col`}
            columns={dates}
            value={spec.period_column}
            onChange={(v) => set({ period_column: v, period_relative: v ? spec.period_relative ?? "this_month" : null })}
            allowEmpty
            emptyLabel="Toutes les dates"
          />
        </Field>
        {spec.period_column && (
          <Field id={`${idPrefix}-period-rel`} label="Période analysée">
            <NativeSelect
              id={`${idPrefix}-period-rel`}
              className="[&_select]:h-9"
              value={spec.period_relative ?? "this_month"}
              onChange={(e) => set({ period_relative: e.target.value as IndicatorSpec["period_relative"] })}
            >
              {RELATIVE_PERIODS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
      </div>

      {showChart && (
        <Field id={`${idPrefix}-chart`} label="Affichage">
          <NativeSelect
            id={`${idPrefix}-chart`}
            className="[&_select]:h-9"
            value={spec.chart ?? ""}
            onChange={(e) => set({ chart: (e.target.value || null) as IndicatorSpec["chart"] })}
          >
            <option value="">Automatique (selon la question et les données)</option>
            {chartGroups(CHART_OPTIONS).map((g) => (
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
      )}
    </div>
  )
}
