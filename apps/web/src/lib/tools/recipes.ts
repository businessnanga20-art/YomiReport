/** Modèles paramétrables des outils (formules, SQL, regex, macros) : résultat immédiat, sans IA. */

export type FieldKind = "column" | "cell" | "range" | "number" | "text" | "name" | "names" | "choice"
export type Field = { key: string; label: string; value: string; kind: FieldKind; options?: { value: string; label: string }[] }
export type Values = Record<string, string>
export type Recipe = {
  id: string
  group: string
  title: string
  /** Mots utilisés par la recherche, en plus du titre. */
  words?: string
  fields: Field[]
  build: (v: Values) => string
  note?: string
}

const PATTERNS: Partial<Record<FieldKind, [RegExp, string]>> = {
  column: [/^[A-Z]{1,3}$/i, "Écrivez une lettre de colonne, par exemple B."],
  cell: [/^\$?[A-Z]{1,3}\$?[1-9]\d{0,6}$/i, "Écrivez une cellule, par exemple A2."],
  range: [/^\$?[A-Z]{1,3}\$?\d{0,7}:\$?[A-Z]{1,3}\$?\d{0,7}$/i, "Écrivez une plage, par exemple A2:A100."],
  number: [/^-?\d+(?:[.,]\d+)?$/, "Écrivez un nombre."],
  name: [/^[\p{L}_][\p{L}\p{N}_. -]{0,60}$/u, "Écrivez un nom simple (lettres, chiffres, _)."],
  names: [/^[\p{L}_][\p{L}\p{N}_. -]{0,60}(?:\s*,\s*[\p{L}_][\p{L}\p{N}_. -]{0,60}){0,19}$/u, "Écrivez des noms séparés par des virgules."],
}

/** Message d'erreur d'un champ, ou null s'il est correct. */
export function fieldError(field: Field, value: string): string | null {
  const v = value.trim()
  if (!v) return "Ce champ est nécessaire."
  if (v.length > 300) return "Texte trop long."
  const rule = PATTERNS[field.kind]
  return rule && !rule[0].test(v) ? rule[1] : null
}

/** Valeurs prêtes à l'emploi : lettres en majuscules, décimales avec un point. */
export function normalizeValues(recipe: Recipe, values: Values): Values {
  return Object.fromEntries(
    recipe.fields.map((f) => {
      const v = (values[f.key] ?? f.value).trim()
      if (f.kind === "column" || f.kind === "cell" || f.kind === "range") return [f.key, v.toUpperCase()]
      if (f.kind === "number") return [f.key, v.replace(",", ".")]
      return [f.key, v]
    })
  )
}

export function searchRecipes(recipes: Recipe[], query: string): Recipe[] {
  const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  const words = plain(query).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w))
  if (!words.length) return recipes
  const scored = recipes.map((r) => {
    const title = plain(r.title)
    const rest = plain(`${r.words ?? ""} ${r.group}`)
    const score = words.reduce((n, w) => {
      const stem = w.length > 5 ? w.slice(0, -2) : w
      return n + (title.includes(stem) ? 2 : rest.includes(stem) ? 1 : 0)
    }, 0)
    return { r, score }
  })
  return scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).map((s) => s.r)
}
const STOP = new Set(["les", "des", "une", "dans", "pour", "avec", "sur", "que", "qui", "est", "par", "aux", "colonne", "cellule", "formule", "calculer", "comment", "faire"])

export const F = {
  col: (key: string, label: string, value: string): Field => ({ key, label, value, kind: "column" }),
  cell: (key: string, label: string, value: string): Field => ({ key, label, value, kind: "cell" }),
  range: (key: string, label: string, value: string): Field => ({ key, label, value, kind: "range" }),
  num: (key: string, label: string, value: string): Field => ({ key, label, value, kind: "number" }),
  text: (key: string, label: string, value: string): Field => ({ key, label, value, kind: "text" }),
  name: (key: string, label: string, value: string): Field => ({ key, label, value, kind: "name" }),
  names: (key: string, label: string, value: string): Field => ({ key, label, value, kind: "names" }),
  choice: (key: string, label: string, options: [string, string][]): Field => ({
    key,
    label,
    value: options[0][0],
    kind: "choice",
    options: options.map(([value, l]) => ({ value, label: l })),
  }),
}
