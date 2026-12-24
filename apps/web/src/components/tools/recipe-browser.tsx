"use client"

import { useMemo, useState } from "react"
import { SearchIcon } from "lucide-react"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { type Recipe, type Values, fieldError, normalizeValues, searchRecipes } from "@/lib/tools/recipes"
import { cn } from "@/lib/utils"

/** Recherche d'un modèle, saisie de ses paramètres et résultat immédiat. */
export function RecipeBrowser({ recipes, children }: { recipes: Recipe[]; children: (output: string, recipe: Recipe) => React.ReactNode }) {
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState(recipes[0].id)
  const [values, setValues] = useState<Record<string, Values>>({})

  const found = useMemo(() => searchRecipes(recipes, query), [recipes, query])
  const recipe = recipes.find((r) => r.id === selected) ?? recipes[0]
  const current = Object.fromEntries(recipe.fields.map((f) => [f.key, values[recipe.id]?.[f.key] ?? f.value]))
  const errors = Object.fromEntries(recipe.fields.map((f) => [f.key, fieldError(f, current[f.key])]))
  const valid = Object.values(errors).every((e) => !e)
  const groups = [...new Set(found.map((r) => r.group))]

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[320px_1fr]">
      <div className="rounded-xl border bg-card p-3 shadow-soft">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input className="h-9 pl-8" placeholder="Que voulez-vous faire ?" aria-label="Rechercher un modèle" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="mt-3 max-h-[28rem] space-y-3 overflow-y-auto">
          {groups.map((g) => (
            <div key={g}>
              <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">{g}</p>
              {found.filter((r) => r.group === g).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={r.id === recipe.id}
                  onClick={() => setSelected(r.id)}
                  className={cn(
                    "block w-full rounded-lg px-2 py-1.5 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    r.id === recipe.id ? "bg-primary/10 font-medium text-primary" : "hover:bg-muted"
                  )}
                >
                  {r.title}
                </button>
              ))}
            </div>
          ))}
          {!found.length && <p className="px-2 py-6 text-center text-sm text-muted-foreground">Aucun modèle ne correspond. Essayez d&apos;autres mots.</p>}
        </div>
      </div>

      <div className="min-w-0 space-y-4 rounded-xl border bg-card p-5 shadow-soft">
        <h2 className="font-semibold tracking-tight">{recipe.title}</h2>
        {recipe.fields.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2">
            {recipe.fields.map((f) => {
              const id = `${recipe.id}-${f.key}`
              const set = (v: string) => setValues((all) => ({ ...all, [recipe.id]: { ...current, [f.key]: v } }))
              return (
                <div key={f.key} className="grid content-start gap-1.5">
                  <Label htmlFor={id}>{f.label}</Label>
                  {f.options ? (
                    <NativeSelect id={id} className="[&_select]:h-9" value={current[f.key]} onChange={(e) => set(e.target.value)}>
                      {f.options.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </NativeSelect>
                  ) : (
                    <Input id={id} className="h-9" value={current[f.key]} aria-invalid={Boolean(errors[f.key])} aria-describedby={errors[f.key] ? `${id}-e` : undefined} onChange={(e) => set(e.target.value)} />
                  )}
                  {errors[f.key] && <p id={`${id}-e`} className="text-xs text-destructive">{errors[f.key]}</p>}
                </div>
              )
            })}
          </div>
        )}
        {valid ? children(recipe.build(normalizeValues(recipe, current)), recipe) : <p className="text-sm text-muted-foreground">Corrigez les champs signalés pour voir le résultat.</p>}
        {recipe.note && <p className="text-sm text-muted-foreground">{recipe.note}</p>}
      </div>
    </div>
  )
}
