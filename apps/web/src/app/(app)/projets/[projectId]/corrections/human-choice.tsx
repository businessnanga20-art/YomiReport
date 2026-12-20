"use client"

import { useState } from "react"
import { CalendarDaysIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { formatNumber } from "@/lib/format"
import type { Step } from "@/lib/quality"
import { cn } from "@/lib/utils"

export type ChoiceGroup = { target: string; members: { value: string; count: number | null }[]; targetCount: number | null }

/** Lit les groupes proposés par l'audit (INC-01 : variantes ; DOU-03 : quasi-doublons). */
export function readGroups(code: string, details: Record<string, unknown>): ChoiceGroup[] {
  const groups = Array.isArray(details.groups) ? (details.groups as Record<string, unknown>[]) : []
  return groups
    .map((g) => {
      const target = String(g.target ?? "")
      if (code === "INC-01") {
        const members = (Array.isArray(g.members) ? g.members : []) as { value?: unknown; count?: unknown }[]
        return {
          target,
          targetCount: typeof g.target_count === "number" ? g.target_count : null,
          members: members.map((m) => ({ value: String(m.value ?? ""), count: typeof m.count === "number" ? m.count : null })),
        }
      }
      const counts = (g.counts ?? {}) as Record<string, number>
      const members = (Array.isArray(g.members) ? g.members : []) as unknown[]
      return {
        target,
        targetCount: typeof counts[target] === "number" ? counts[target] : null,
        members: members.map((m) => ({ value: String(m), count: typeof counts[String(m)] === "number" ? counts[String(m)] : null })),
      }
    })
    .filter((g) => g.target && g.members.length)
}

type GroupState = { enabled: boolean; target: string; checked: string[] }

/**
 * Regroupement validé par l'utilisateur (section 6.3) : cases à cocher, valeur cible modifiable,
 * « tout accepter ». Produit un `map_values` (INC-01) ou un `merge_fuzzy_duplicates` (DOU-03).
 */
export function GroupChooser({
  code,
  column,
  groups,
  onChange,
}: {
  code: string
  column: string
  groups: ChoiceGroup[]
  onChange: (step: Step | null) => void
}) {
  const [state, setState] = useState<GroupState[]>(() =>
    groups.map((g) => ({ enabled: true, target: g.target, checked: g.members.map((m) => m.value) }))
  )

  const emit = (next: GroupState[]) => {
    setState(next)
    onChange(buildStep(code, column, groups, next))
  }
  const update = (i: number, patch: Partial<GroupState>) => emit(state.map((s, j) => (j === i ? { ...s, ...patch } : s)))
  const enabledCount = state.filter((s) => s.enabled && (s.checked.length > 0 || s.target.trim() !== groups[state.indexOf(s)]?.target)).length

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Ces écritures désignent-elles la même chose ? Cochez celles à regrouper et ajustez l&apos;écriture retenue.
        </p>
        <div className="flex gap-1">
          <Button variant="ghost" size="sm" onClick={() => emit(state.map((s, i) => ({ ...s, enabled: true, checked: groups[i].members.map((m) => m.value) })))}>
            Tout accepter
          </Button>
          <Button variant="ghost" size="sm" onClick={() => emit(state.map((s) => ({ ...s, enabled: false })))}>
            Tout refuser
          </Button>
        </div>
      </div>
      <ul className="max-h-[50vh] space-y-2 overflow-y-auto pr-1">
        {groups.map((g, i) => {
          const s = state[i]
          return (
            <li key={i} className={cn("rounded-lg border p-3 transition-opacity", !s.enabled && "opacity-55")}>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  aria-label={`Regrouper sous « ${s.target} »`}
                  checked={s.enabled}
                  onChange={(e) => update(i, { enabled: e.target.checked })}
                />
                <span className="text-sm text-muted-foreground">Écrire</span>
                <Input
                  className="h-8 w-60 font-medium"
                  aria-label="Écriture retenue"
                  value={s.target}
                  disabled={!s.enabled}
                  onChange={(e) => update(i, { target: e.target.value })}
                />
                {g.targetCount !== null && <span className="text-xs text-muted-foreground tabular-nums">{formatNumber(g.targetCount)} ligne(s) déjà ainsi</span>}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5 pl-6">
                {g.members.map((m) => {
                  const on = s.checked.includes(m.value)
                  return (
                    <label
                      key={m.value}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-xs",
                        on && s.enabled ? "border-primary/40 bg-primary/5" : "bg-transparent"
                      )}
                    >
                      <input
                        type="checkbox"
                        className="size-3.5 accent-primary"
                        checked={on}
                        disabled={!s.enabled}
                        onChange={(e) => update(i, { checked: e.target.checked ? [...s.checked, m.value] : s.checked.filter((v) => v !== m.value) })}
                      />
                      « {m.value} »{m.count !== null && <span className="text-muted-foreground">×{m.count}</span>}
                    </label>
                  )
                })}
              </div>
            </li>
          )
        })}
      </ul>
      <p className="text-xs text-muted-foreground">
        {enabledCount} groupe{enabledCount > 1 ? "s" : ""} retenu{enabledCount > 1 ? "s" : ""} sur {groups.length}.
      </p>
    </div>
  )
}

function buildStep(code: string, column: string, groups: ChoiceGroup[], state: GroupState[]): Step | null {
  const chosen = state
    .map((s, i) => {
      const target = s.target.trim()
      const members = [...s.checked]
      // Écriture retenue modifiée : l'écriture d'origine est aussi remplacée.
      if (target && target !== groups[i].target) members.push(groups[i].target)
      return { enabled: s.enabled, target, members: members.filter((m) => m !== target) }
    })
    .filter((g) => g.enabled && g.target && g.members.length)
  if (!chosen.length) return null
  if (code === "INC-01") {
    const mapping: Record<string, string> = {}
    for (const g of chosen) for (const m of g.members) mapping[m] = g.target
    return { op: "map_values", params: { column, mapping } }
  }
  return { op: "merge_fuzzy_duplicates", params: { column, groups: chosen.map((g) => ({ target: g.target, members: g.members })) } }
}

function swapDayMonth(format: string) {
  return format.replace(/%d|%m/g, (t) => (t === "%d" ? "%m" : "%d"))
}

/** Choix de l'ordre jour / mois pour des dates ambiguës (section 6.3). */
export function DateOrderChooser({
  step,
  details,
  onChange,
}: {
  step: Step
  details: Record<string, unknown>
  onChange: (step: Step) => void
}) {
  const dayfirst = step.params.dayfirst !== false
  const examples = Array.isArray(details.ambiguous_examples) ? (details.ambiguous_examples as unknown[]).map(String) : []
  const count = typeof details.ambiguous_count === "number" ? details.ambiguous_count : null
  const choose = (next: boolean) => {
    if (next === dayfirst) return
    const formats = Array.isArray(step.params.formats) ? (step.params.formats as string[]).map(swapDayMonth) : step.params.formats
    onChange({ op: step.op, params: { ...step.params, dayfirst: next, ...(formats ? { formats } : {}) } })
  }
  return (
    <div className="space-y-2 rounded-lg border border-severity-major/30 bg-severity-major/5 p-3">
      <p className="flex items-center gap-2 text-sm font-medium">
        <CalendarDaysIcon className="size-4 text-severity-major" />
        Dates ambiguës{count !== null ? ` (${formatNumber(count)})` : ""} : dans quel ordre sont-elles écrites ?
      </p>
      {examples.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Exemples : {examples.map((e) => `« ${e} »`).join(", ")}
          {typeof details.dayfirst_evidence === "string" ? ` — ${details.dayfirst_evidence}` : ""}
        </p>
      )}
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Ordre jour / mois">
        {[
          { v: true, label: "Jour puis mois (JJ/MM/AAAA)" },
          { v: false, label: "Mois puis jour (MM/JJ/AAAA)" },
        ].map((o) => (
          <button
            key={String(o.v)}
            type="button"
            role="radio"
            aria-checked={dayfirst === o.v}
            onClick={() => choose(o.v)}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-sm transition-colors",
              dayfirst === o.v ? "border-primary bg-primary/10 font-medium text-primary" : "bg-card hover:bg-muted"
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Utilisez « Aperçu » pour vérifier le résultat avant d&apos;appliquer.</p>
    </div>
  )
}
