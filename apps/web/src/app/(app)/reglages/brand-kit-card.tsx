"use client"

import { useState, useTransition } from "react"
import { PlusIcon, XIcon } from "lucide-react"
import { toast } from "sonner"

import { DEFAULT_PALETTE } from "@/components/analysis/palette"
import { Field } from "@/components/forms/field"
import { SubmitButton } from "@/components/forms/submit-button"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { updateBrandKitAction } from "./actions"

export function BrandKitCard({ palette, footer, allowed }: { palette: string[]; footer: string; allowed: boolean }) {
  const [colors, setColors] = useState(palette)
  const [text, setText] = useState(footer)
  const [pending, start] = useTransition()
  return (
    <Card>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          start(async () => {
            const res = await updateBrandKitAction({ palette: colors, footer: text })
            if (res.ok) toast.success(res.message)
            else toast.error(res.error)
          })
        }}
      >
        <CardHeader>
          <CardTitle>Charte des graphiques et des rapports</CardTitle>
          <CardDescription>Appliquée aux graphiques, aux rapports et aux contenus partagés.{!allowed && " Incluse dans les formules Pro et Équipe."}</CardDescription>
        </CardHeader>
        <CardContent className="mt-4 grid gap-4">
          <fieldset disabled={!allowed} className="space-y-2">
            <legend className="text-sm font-medium">Couleurs des graphiques, dans l&apos;ordre</legend>
            <div className="flex flex-wrap items-center gap-2">
              {colors.map((c, i) => (
                <span key={i} className="relative">
                  <input
                    type="color"
                    aria-label={`Couleur ${i + 1}`}
                    value={c}
                    onChange={(e) => setColors(colors.map((x, j) => (j === i ? e.target.value.toUpperCase() : x)))}
                    className="h-9 w-12 cursor-pointer rounded-lg border bg-transparent p-1"
                  />
                  <button type="button" aria-label={`Retirer la couleur ${i + 1}`} onClick={() => setColors(colors.filter((_, j) => j !== i))} className="absolute -top-1.5 -right-1.5 rounded-full border bg-card p-0.5">
                    <XIcon className="size-3" />
                  </button>
                </span>
              ))}
              {colors.length < 8 && (
                <Button type="button" variant="outline" className="h-9" onClick={() => setColors([...colors, DEFAULT_PALETTE[colors.length]])}>
                  <PlusIcon data-icon="inline-start" />
                  Ajouter une couleur
                </Button>
              )}
            </div>
            {!colors.length && <p className="text-sm text-muted-foreground">Sans couleur choisie, les graphiques gardent celles de YomiReport.</p>}
          </fieldset>
          <Field id="brand-footer" label="Pied de page des rapports" hint="Ex. « Document interne — Direction financière ». Vide : « Réalisé avec YomiReport ».">
            <Input id="brand-footer" className="h-9" maxLength={200} disabled={!allowed} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
        </CardContent>
        <CardFooter className="mt-6 justify-end">
          <SubmitButton pending={pending} disabled={!allowed}>
            Enregistrer
          </SubmitButton>
        </CardFooter>
      </form>
    </Card>
  )
}
