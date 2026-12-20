"use client"

import { useState, useTransition } from "react"
import { ListChecksIcon, Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { SEVERITIES, SEVERITY_BADGE, SEVERITY_LABELS, type Severity } from "@/lib/quality"
import { deleteCustomRuleAction, saveCustomRuleAction, toggleCustomRuleAction } from "../quality-actions"

type RuleType = "range" | "implies" | "equation" | "pattern" | "compare"
export type RuleDefinition = {
  type: RuleType
  severity?: Severity
  column?: string
  min?: number | null
  max?: number | null
  if?: { column: string; equals: string }
  then?: { column: string; equals: string }
  target?: string
  left?: string
  right?: string
  op?: string
  tolerance?: number
  regex?: string
}
export type CustomRule = { id: string; name: string; active: boolean; definition: RuleDefinition }

const TYPE_LABELS: Record<RuleType, string> = {
  range: "Valeur entre deux bornes",
  implies: "Si… alors…",
  compare: "Comparaison entre deux colonnes",
  equation: "Calcul entre colonnes",
  pattern: "Motif d'écriture (code, identifiant)",
}

const COMPARE_OPS = [
  { value: ">=", label: "≥ (supérieur ou égal à)" },
  { value: ">", label: "> (supérieur à)" },
  { value: "<=", label: "≤ (inférieur ou égal à)" },
  { value: "<", label: "< (inférieur à)" },
  { value: "=", label: "= (égal à)" },
  { value: "!=", label: "≠ (différent de)" },
]
const CALC_OPS = [
  { value: "*", label: "×" },
  { value: "+", label: "+" },
  { value: "-", label: "−" },
  { value: "/", label: "÷" },
]
const OP_SYMBOL: Record<string, string> = { ">=": "≥", ">": ">", "<=": "≤", "<": "<", "=": "=", "!=": "≠", "*": "×", "+": "+", "-": "−", "/": "÷" }

/** Phrase française d'une règle. */
export function ruleSentence(d: RuleDefinition): string {
  const q = (s?: string) => `« ${s ?? "?"} »`
  switch (d.type) {
    case "range":
      if (d.min != null && d.max != null) return `${q(d.column)} doit être entre ${d.min} et ${d.max}`
      if (d.min != null) return `${q(d.column)} doit être supérieur ou égal à ${d.min}`
      return `${q(d.column)} doit être inférieur ou égal à ${d.max}`
    case "implies":
      return `si ${q(d.if?.column)} = ${q(d.if?.equals)} alors ${q(d.then?.column)} = ${q(d.then?.equals)}`
    case "compare":
      return `${q(d.left)} ${OP_SYMBOL[d.op ?? ">="] ?? d.op} ${q(d.right)}`
    case "equation":
      return `${q(d.target)} = ${q(d.left)} ${OP_SYMBOL[d.op ?? "*"] ?? d.op} ${q(d.right)}`
    case "pattern":
      return `${q(d.column)} doit suivre le motif ${d.regex}`
  }
}

type Draft = {
  id: string | null
  name: string
  active: boolean
  type: RuleType
  severity: Severity
  column: string
  min: string
  max: string
  ifColumn: string
  ifEquals: string
  thenColumn: string
  thenEquals: string
  target: string
  left: string
  right: string
  op: string
  tolerance: string
  regex: string
  prefix: string
  letters: string
  digits: string
  advanced: boolean
}

function toDraft(rule: CustomRule | null): Draft {
  const d = rule?.definition
  return {
    id: rule?.id ?? null,
    name: rule?.name ?? "",
    active: rule?.active ?? true,
    type: d?.type ?? "range",
    severity: d?.severity ?? "importante",
    column: d?.column ?? "",
    min: d?.min != null ? String(d.min) : "",
    max: d?.max != null ? String(d.max) : "",
    ifColumn: d?.if?.column ?? "",
    ifEquals: d?.if?.equals ?? "",
    thenColumn: d?.then?.column ?? "",
    thenEquals: d?.then?.equals ?? "",
    target: d?.target ?? "",
    left: d?.left ?? "",
    right: d?.right ?? "",
    op: d?.op ?? (d?.type === "equation" ? "*" : ">="),
    tolerance: d?.tolerance != null ? String(d.tolerance) : "0.01",
    regex: d?.regex ?? "",
    prefix: "",
    letters: "3",
    digits: "4",
    advanced: Boolean(d?.regex),
  }
}

function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function builtRegex(d: Draft) {
  const letters = Number(d.letters) || 0
  const digits = Number(d.digits) || 0
  return `${escapeRegex(d.prefix.trim())}${letters ? `[A-Za-z]{${letters}}` : ""}${digits ? `[0-9]{${digits}}` : ""}`
}

function num(s: string): number | null {
  if (!s.trim()) return null
  const n = Number(s.replace(",", ".").replace(/\s/g, ""))
  return Number.isFinite(n) ? n : null
}

function toDefinition(d: Draft): RuleDefinition {
  switch (d.type) {
    case "range":
      return { type: "range", column: d.column, min: num(d.min), max: num(d.max), severity: d.severity }
    case "implies":
      return {
        type: "implies",
        if: { column: d.ifColumn, equals: d.ifEquals },
        then: { column: d.thenColumn, equals: d.thenEquals },
        severity: d.severity,
      }
    case "compare":
      return { type: "compare", left: d.left, op: d.op, right: d.right, severity: d.severity }
    case "equation":
      return { type: "equation", target: d.target, left: d.left, op: d.op, right: d.right, tolerance: num(d.tolerance) ?? 0.01, severity: d.severity }
    case "pattern":
      return { type: "pattern", column: d.column, regex: d.advanced ? d.regex : builtRegex(d), severity: d.severity }
  }
}

function ColumnSelect({ value, onChange, columns, label, id }: { value: string; onChange: (v: string) => void; columns: string[]; label: string; id: string }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choisir une colonne…</option>
        {columns.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </NativeSelect>
    </div>
  )
}

/** Règles personnalisées du projet (section 5.6) : éditeur sans code. */
export function CustomRules({ projectId, rules, columns }: { projectId: string; rules: CustomRule[]; columns: string[] }) {
  const [editing, setEditing] = useState<Draft | null>(null)
  const [pending, startTransition] = useTransition()
  const [busyId, setBusyId] = useState<string | null>(null)
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setEditing((d) => (d ? { ...d, [key]: value } : d))

  const save = () => {
    if (!editing) return
    startTransition(async () => {
      const res = await saveCustomRuleAction(projectId, {
        id: editing.id,
        name: editing.name,
        active: editing.active,
        definition: toDefinition(editing),
      })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success(res.message ?? "Règle enregistrée.")
      setEditing(null)
    })
  }

  const toggle = (rule: CustomRule) => {
    setBusyId(rule.id)
    startTransition(async () => {
      const res = await toggleCustomRuleAction(projectId, rule.id, !rule.active)
      setBusyId(null)
      if (!res.ok) toast.error(res.error)
    })
  }

  const remove = (rule: CustomRule) => {
    if (!window.confirm(`Supprimer la règle « ${rule.name} » ?`)) return
    setBusyId(rule.id)
    startTransition(async () => {
      const res = await deleteCustomRuleAction(projectId, rule.id)
      setBusyId(null)
      if (!res.ok) toast.error(res.error)
      else toast.success("Règle supprimée.")
    })
  }

  return (
    <section aria-labelledby="rules-title" className="rounded-xl border bg-card p-5 shadow-soft">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="rules-title" className="flex items-center gap-2 text-base font-semibold tracking-tight">
            <ListChecksIcon className="size-4 text-primary" />
            Règles personnalisées
          </h3>
          <p className="text-sm text-muted-foreground">
            Vos propres règles métier, vérifiées à chaque audit de ce projet (contrôle LOG-06).
          </p>
        </div>
        <Button variant="outline" className="h-9" onClick={() => setEditing(toDraft(null))} disabled={columns.length === 0}>
          <PlusIcon data-icon="inline-start" />
          Nouvelle règle
        </Button>
      </div>

      {rules.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          Aucune règle pour l&apos;instant. Exemples : « l&apos;âge doit être entre 0 et 120 », « la date de fin doit être postérieure à la
          date de début », « le montant = quantité × prix ».
        </p>
      ) : (
        <ul className="mt-4 divide-y rounded-lg border">
          {rules.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {r.name}
                  <Badge variant={SEVERITY_BADGE[r.definition.severity ?? "importante"]}>{SEVERITY_LABELS[r.definition.severity ?? "importante"]}</Badge>
                  {!r.active && <Badge variant="outline">Désactivée</Badge>}
                </p>
                <p className="truncate text-xs text-muted-foreground">{ruleSentence(r.definition)}</p>
              </div>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" className="size-4 accent-primary" checked={r.active} disabled={busyId === r.id} onChange={() => toggle(r)} />
                Active
              </label>
              <Button variant="ghost" size="icon-sm" aria-label={`Modifier la règle ${r.name}`} onClick={() => setEditing(toDraft(r))}>
                <PencilIcon />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label={`Supprimer la règle ${r.name}`} onClick={() => remove(r)} disabled={busyId === r.id}>
                <Trash2Icon />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing?.id ? "Modifier la règle" : "Nouvelle règle"}</DialogTitle>
            <DialogDescription>Décrivez la règle avec vos colonnes : elle sera appliquée au prochain audit.</DialogDescription>
          </DialogHeader>
          {editing && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                <div className="space-y-1.5">
                  <Label htmlFor="rule-name">Nom de la règle</Label>
                  <Input id="rule-name" value={editing.name} maxLength={200} placeholder="Ex. Âge plausible" onChange={(e) => set("name", e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rule-severity">Gravité</Label>
                  <NativeSelect id="rule-severity" className="w-36" value={editing.severity} onChange={(e) => set("severity", e.target.value as Severity)}>
                    {SEVERITIES.map((s) => (
                      <option key={s} value={s}>
                        {SEVERITY_LABELS[s]}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rule-type">Type de règle</Label>
                <NativeSelect
                  id="rule-type"
                  value={editing.type}
                  onChange={(e) => {
                    const type = e.target.value as RuleType
                    setEditing((d) => (d ? { ...d, type, op: type === "equation" ? "*" : ">=" } : d))
                  }}
                >
                  {(Object.keys(TYPE_LABELS) as RuleType[]).map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABELS[t]}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              <div className="space-y-3 rounded-lg border bg-surface-2 p-3">
                {editing.type === "range" && (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <ColumnSelect id="r-col" label="La colonne" value={editing.column} onChange={(v) => set("column", v)} columns={columns} />
                    <div className="space-y-1.5">
                      <Label htmlFor="r-min">doit être ≥</Label>
                      <Input id="r-min" inputMode="decimal" placeholder="Minimum" value={editing.min} onChange={(e) => set("min", e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="r-max">et ≤</Label>
                      <Input id="r-max" inputMode="decimal" placeholder="Maximum" value={editing.max} onChange={(e) => set("max", e.target.value)} />
                    </div>
                  </div>
                )}
                {editing.type === "implies" && (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <ColumnSelect id="i-col" label="Si la colonne" value={editing.ifColumn} onChange={(v) => set("ifColumn", v)} columns={columns} />
                      <div className="space-y-1.5">
                        <Label htmlFor="i-eq">vaut</Label>
                        <Input id="i-eq" placeholder="Ex. Homme" value={editing.ifEquals} onChange={(e) => set("ifEquals", e.target.value)} />
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <ColumnSelect id="t-col" label="alors la colonne" value={editing.thenColumn} onChange={(v) => set("thenColumn", v)} columns={columns} />
                      <div className="space-y-1.5">
                        <Label htmlFor="t-eq">doit valoir</Label>
                        <Input id="t-eq" placeholder="Ex. Non" value={editing.thenEquals} onChange={(e) => set("thenEquals", e.target.value)} />
                      </div>
                    </div>
                  </>
                )}
                {editing.type === "compare" && (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <ColumnSelect id="c-left" label="La colonne" value={editing.left} onChange={(v) => set("left", v)} columns={columns} />
                    <div className="space-y-1.5">
                      <Label htmlFor="c-op">doit être</Label>
                      <NativeSelect id="c-op" value={editing.op} onChange={(e) => set("op", e.target.value)}>
                        {COMPARE_OPS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                    <ColumnSelect id="c-right" label="la colonne" value={editing.right} onChange={(v) => set("right", v)} columns={columns} />
                  </div>
                )}
                {editing.type === "equation" && (
                  <>
                    <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr]">
                      <ColumnSelect id="e-left" label="La colonne" value={editing.left} onChange={(v) => set("left", v)} columns={columns} />
                      <div className="space-y-1.5">
                        <Label htmlFor="e-op">Opération</Label>
                        <NativeSelect id="e-op" className="w-20" value={editing.op} onChange={(e) => set("op", e.target.value)}>
                          {CALC_OPS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                      <ColumnSelect id="e-right" label="la colonne" value={editing.right} onChange={(v) => set("right", v)} columns={columns} />
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <ColumnSelect id="e-target" label="doit être égal à la colonne" value={editing.target} onChange={(v) => set("target", v)} columns={columns} />
                      <div className="space-y-1.5">
                        <Label htmlFor="e-tol">Tolérance relative</Label>
                        <Input id="e-tol" inputMode="decimal" value={editing.tolerance} onChange={(e) => set("tolerance", e.target.value)} />
                      </div>
                    </div>
                  </>
                )}
                {editing.type === "pattern" && (
                  <>
                    <ColumnSelect id="p-col" label="La colonne" value={editing.column} onChange={(v) => set("column", v)} columns={columns} />
                    {editing.advanced ? (
                      <div className="space-y-1.5">
                        <Label htmlFor="p-regex">Motif (expression régulière)</Label>
                        <Input id="p-regex" className="font-mono" value={editing.regex} onChange={(e) => set("regex", e.target.value)} />
                      </div>
                    ) : (
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="space-y-1.5">
                          <Label htmlFor="p-prefix">Préfixe fixe</Label>
                          <Input id="p-prefix" placeholder="Ex. EMP" value={editing.prefix} onChange={(e) => set("prefix", e.target.value)} />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="p-letters">puis lettres</Label>
                          <Input id="p-letters" inputMode="numeric" value={editing.letters} onChange={(e) => set("letters", e.target.value)} />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="p-digits">puis chiffres</Label>
                          <Input id="p-digits" inputMode="numeric" value={editing.digits} onChange={(e) => set("digits", e.target.value)} />
                        </div>
                      </div>
                    )}
                    <button type="button" className="text-xs text-primary underline-offset-2 hover:underline" onClick={() => set("advanced", !editing.advanced)}>
                      {editing.advanced ? "Utiliser l'assistant de motif" : "Saisir un motif avancé"}
                    </button>
                  </>
                )}
              </div>
              <p className="rounded-lg bg-primary/5 px-3 py-2 text-sm">
                <span className="text-muted-foreground">Règle : </span>
                {ruleSentence(toDefinition(editing))}
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" className="h-9" onClick={() => setEditing(null)}>
              Annuler
            </Button>
            <Button className="h-9" onClick={save} disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              Enregistrer la règle
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
