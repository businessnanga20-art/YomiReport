"use client"

import { useState } from "react"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import type { JsonSchema, OperationInfo } from "@/lib/quality"
import { cn } from "@/lib/utils"

/** Libellés français des paramètres (noms techniques du moteur). */
const PARAM_LABELS: Record<string, string> = {
  aggfunc: "Agrégation",
  case_insensitive: "Ignorer la casse",
  column: "Colonne",
  columns: "Colonnes",
  condition: "Condition",
  date_column: "Colonne de date",
  dayfirst: "Le jour est écrit avant le mois (JJ/MM)",
  decimal: "Séparateur décimal",
  drop_originals: "Supprimer les colonnes d'origine",
  end: "Date de fin",
  expression: "Formule",
  false_values: "Valeurs signifiant « non »",
  fill: "Caractère de remplissage",
  flag_column: "Nom de la colonne indicatrice",
  formats: "Formats de date",
  group_column: "Colonne des groupes",
  groups: "Groupes",
  how: "Condition de suppression",
  header: "Première ligne = en-tête",
  id_column: "Colonne identifiant",
  id_columns: "Colonnes identifiantes",
  ignore_case: "Ignorer la casse",
  index: "Colonnes de regroupement",
  into: "Nouvelle(s) colonne(s)",
  keep: "Tableau à conserver",
  keep_last: "Caractères visibles à la fin",
  keep_original: "Conserver la colonne d'origine",
  keywords: "Mots-clés",
  kind: "Élément à extraire",
  label: "Libellé",
  left: "Opérande de gauche",
  mapping: "Table de correspondance",
  mask: "Caractère de masquage",
  max: "Maximum",
  method: "Méthode",
  min: "Minimum",
  mode: "Casse",
  on_invalid: "Valeurs invalides",
  other: "Valeur si rien ne correspond",
  op: "Opération",
  rates: "Taux de change",
  regex: "Motif (expression régulière)",
  region: "Pays par défaut (code)",
  right: "Opérande de droite",
  row: "Ligne d'en-tête (n°)",
  rows: "Lignes (positions)",
  rules: "Catégories et mots-clés",
  separator: "Séparateur",
  source_currency: "Monnaie d'origine",
  source_unit: "Unité d'origine",
  start: "Date de début",
  strategy: "Ligne à conserver",
  strip_symbols: "Retirer les symboles (€, %, GNF…)",
  target: "Cible",
  target_unit: "Unité cible",
  thousands: "Séparateur de milliers",
  true_values: "Valeurs signifiant « oui »",
  value: "Valeur",
  value_columns: "Colonnes de valeurs",
  value_name: "Nom de la colonne des valeurs",
  values: "Valeurs",
  var_name: "Nom de la colonne des variables",
  width: "Largeur",
}

const ENUM_LABELS: Record<string, Record<string, string>> = {
  mode: { lower: "minuscules", upper: "MAJUSCULES", title: "Majuscule À Chaque Mot", sentence: "Majuscule en début de texte" },
  method: { mean: "Moyenne", median: "Médiane", mode: "Valeur la plus fréquente", constant: "Valeur fixe", ffill: "Valeur précédente", bfill: "Valeur suivante", interpolate: "Valeur intermédiaire (interpolation)", group_mean: "Moyenne du groupe", group_median: "Médiane du groupe" },
  how: { any: "Au moins une valeur manque", all: "Toutes les valeurs manquent" },
  strategy: { most_recent: "La plus récente", most_complete: "La plus complète", first: "La première rencontrée" },
  on_invalid: { keep: "Laisser telles quelles", null: "Vider", flag: "Signaler dans une colonne" },
  aggfunc: { first: "Première valeur", sum: "Somme", mean: "Moyenne", count: "Nombre", min: "Minimum", max: "Maximum" },
  decimal: { ",": "Virgule ( , )", ".": "Point ( . )" },
  thousands: { " ": "Espace", ".": "Point", ",": "Virgule", "'": "Apostrophe", "": "Aucun" },
  kind: { email: "Adresse e-mail", phone: "Téléphone", url: "Adresse web", date: "Date", number: "Nombre", hashtag: "Mot-dièse" },
  op: { "+": "+", "-": "−", "*": "×", "/": "÷" },
}

const COLUMN_STRING = new Set(["column", "id_column", "date_column", "start", "end"])
const COLUMN_ARRAY = new Set(["columns", "id_columns", "value_columns", "index"])

function resolve(schema: JsonSchema, root: JsonSchema): JsonSchema {
  if (schema.$ref) {
    const key = schema.$ref.split("/").pop() ?? ""
    return { ...(root.$defs?.[key] ?? {}), ...schema, $ref: undefined }
  }
  return schema
}

/** Retire le « ou null » d'un anyOf pour obtenir le type utile. */
function unwrap(schema: JsonSchema, root: JsonSchema): { schema: JsonSchema; nullable: boolean } {
  const s = resolve(schema, root)
  if (s.anyOf) {
    const nonNull = s.anyOf.filter((x) => x.type !== "null")
    const nullable = nonNull.length < s.anyOf.length
    if (nonNull.length === 1) return { schema: { ...resolve(nonNull[0], root), default: s.default }, nullable }
    return { schema: s, nullable }
  }
  return { schema: s, nullable: false }
}

type FieldKind = "column" | "columns" | "enum" | "boolean" | "number" | "string" | "strings" | "integers" | "json"

function fieldKind(op: string, name: string, s: JsonSchema): FieldKind {
  const t = Array.isArray(s.type) ? s.type[0] : s.type
  if (s.enum) return "enum"
  if (s.anyOf) return "json"
  if (t === "boolean") return "boolean"
  if (t === "number" || t === "integer") return "number"
  if (t === "string") {
    if (COLUMN_STRING.has(name)) return "column"
    if (op === "pivot" && (name === "columns" || name === "values")) return "column"
    if (op === "recompute_column" && name === "target") return "column"
    return "string"
  }
  if (t === "array") {
    const it = s.items ? (Array.isArray(s.items.type) ? s.items.type[0] : s.items.type) : undefined
    if (it === "string" && !s.items?.$ref && !s.items?.properties) return COLUMN_ARRAY.has(name) ? "columns" : "strings"
    if (it === "integer" || it === "number") return "integers"
    return "json"
  }
  return "json"
}

export function paramLabel(name: string) {
  return PARAM_LABELS[name] ?? name
}

/**
 * Formulaire généré depuis le schéma JSON des paramètres d'une opération :
 * textes, nombres, cases à cocher, listes, sélecteurs de colonnes ; JSON pour les cas complexes.
 */
export function StepParamsForm({
  operation,
  params,
  columns,
  onChange,
  onJsonError,
}: {
  operation: OperationInfo
  params: Record<string, unknown>
  columns: string[]
  onChange: (params: Record<string, unknown>) => void
  onJsonError?: (field: string, error: string | null) => void
}) {
  const root = operation.params_schema
  const props = Object.entries(root.properties ?? {})
  const required = new Set(root.required ?? [])
  const [jsonDrafts, setJsonDrafts] = useState<Record<string, string>>({})
  const [jsonErrors, setJsonErrors] = useState<Record<string, string | null>>({})

  if (props.length === 0) {
    return <p className="text-sm text-muted-foreground">Cette opération n&apos;a aucun paramètre.</p>
  }

  const set = (name: string, value: unknown) => {
    const next = { ...params }
    if (value === undefined || value === "" || (Array.isArray(value) && value.length === 0 && !required.has(name))) delete next[name]
    else next[name] = value
    onChange(next)
  }

  return (
    <div className="space-y-4">
      {props.map(([name, raw]) => {
        const { schema } = unwrap(raw, root)
        const kind = fieldKind(operation.op, name, schema)
        const id = `param-${name}`
        const value = params[name] ?? undefined
        const label = (
          <Label htmlFor={id}>
            {paramLabel(name)}
            {required.has(name) && <span className="text-destructive"> *</span>}
          </Label>
        )
        switch (kind) {
          case "boolean":
            return (
              <label key={name} className="flex items-center gap-2 text-sm">
                <input
                  id={id}
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={Boolean(value ?? schema.default)}
                  onChange={(e) => set(name, e.target.checked)}
                />
                {paramLabel(name)}
              </label>
            )
          case "column":
            return (
              <div key={name} className="space-y-1.5">
                {label}
                <NativeSelect id={id} value={typeof value === "string" ? value : ""} onChange={(e) => set(name, e.target.value || undefined)}>
                  <option value="">Choisir une colonne…</option>
                  {columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  {typeof value === "string" && value && !columns.includes(value) && <option value={value}>{value} (absente)</option>}
                </NativeSelect>
              </div>
            )
          case "columns": {
            const selected = Array.isArray(value) ? (value as string[]) : []
            return (
              <fieldset key={name} className="space-y-1.5">
                <legend className="text-sm font-medium">
                  {paramLabel(name)}
                  {!required.has(name) && <span className="font-normal text-muted-foreground"> — vide = toutes les colonnes</span>}
                </legend>
                <div className="grid max-h-44 grid-cols-2 gap-1 overflow-y-auto rounded-lg border p-2">
                  {columns.map((c) => (
                    <label key={c} className="flex min-w-0 items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-4 shrink-0 accent-primary"
                        checked={selected.includes(c)}
                        onChange={(e) => set(name, e.target.checked ? [...selected, c] : selected.filter((x) => x !== c))}
                      />
                      <span className="truncate">{c}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )
          }
          case "enum":
            return (
              <div key={name} className="space-y-1.5">
                {label}
                <NativeSelect
                  id={id}
                  value={value === undefined ? String(schema.default ?? "") : String(value)}
                  onChange={(e) => set(name, e.target.value)}
                >
                  {schema.default === undefined && value === undefined && <option value="">Choisir…</option>}
                  {(schema.enum ?? []).map((v) => (
                    <option key={String(v)} value={String(v)}>
                      {ENUM_LABELS[name]?.[String(v)] ?? String(v)}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )
          case "number":
            return (
              <div key={name} className="space-y-1.5">
                {label}
                <Input
                  id={id}
                  type="number"
                  step="any"
                  value={typeof value === "number" ? value : ""}
                  placeholder={schema.default !== undefined && schema.default !== null ? String(schema.default) : undefined}
                  onChange={(e) => set(name, e.target.value === "" ? undefined : Number(e.target.value))}
                />
              </div>
            )
          case "string":
            return (
              <div key={name} className="space-y-1.5">
                {label}
                <Input
                  id={id}
                  value={typeof value === "string" ? value : value === undefined ? "" : String(value)}
                  placeholder={typeof schema.default === "string" ? schema.default : undefined}
                  list={operation.op === "recompute_column" && (name === "left" || name === "right") ? "param-columns" : undefined}
                  onChange={(e) => set(name, e.target.value)}
                />
                {operation.op === "recompute_column" && (
                  <datalist id="param-columns">
                    {columns.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                )}
              </div>
            )
          case "strings":
          case "integers": {
            const list = Array.isArray(value) ? (value as unknown[]) : []
            return (
              <div key={name} className="space-y-1.5">
                {label}
                <Textarea
                  id={id}
                  rows={3}
                  className="font-mono text-xs"
                  defaultValue={kind === "integers" ? list.join(", ") : list.join("\n")}
                  placeholder={kind === "integers" ? "Ex. 3, 18, 42" : "Une valeur par ligne"}
                  onChange={(e) => {
                    const parts =
                      kind === "integers"
                        ? e.target.value
                            .split(/[\s,;]+/)
                            .filter(Boolean)
                            .map(Number)
                            .filter((n) => Number.isFinite(n))
                        : e.target.value.split("\n").filter((x) => x.length > 0)
                    set(name, parts.length ? parts : undefined)
                  }}
                />
                {kind === "integers" && <p className="text-xs text-muted-foreground">Positions des lignes (la première ligne vaut 0).</p>}
              </div>
            )
          }
          default: {
            const draft = jsonDrafts[name] ?? (value === undefined ? "" : JSON.stringify(value, null, 2))
            return (
              <div key={name} className="space-y-1.5">
                {label}
                <Textarea
                  id={id}
                  rows={Math.min(12, Math.max(3, draft.split("\n").length))}
                  className={cn("font-mono text-xs", jsonErrors[name] && "border-destructive")}
                  value={draft}
                  onChange={(e) => {
                    const text = e.target.value
                    setJsonDrafts((d) => ({ ...d, [name]: text }))
                    if (!text.trim()) {
                      setJsonErrors((er) => ({ ...er, [name]: null }))
                      onJsonError?.(name, null)
                      set(name, undefined)
                      return
                    }
                    try {
                      const parsed = JSON.parse(text)
                      setJsonErrors((er) => ({ ...er, [name]: null }))
                      onJsonError?.(name, null)
                      set(name, parsed)
                    } catch {
                      setJsonErrors((er) => ({ ...er, [name]: "Format JSON invalide." }))
                      onJsonError?.(name, "Format JSON invalide.")
                    }
                  }}
                />
                {jsonErrors[name] ? (
                  <p className="text-xs text-destructive">{jsonErrors[name]}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">Paramètre avancé, au format JSON.</p>
                )}
              </div>
            )
          }
        }
      })}
    </div>
  )
}
