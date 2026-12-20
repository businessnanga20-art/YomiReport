"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { toast } from "sonner"

import type { TargetOption } from "@/components/assistant/types"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import type { ActionResult } from "@/lib/action-result"

const NEW = "__nouveau__"

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  kind: "dashboard" | "report"
  targets: TargetOption[]
  defaultTitle: string
  href: string
  submit: (input: { targetId: string | null; newName?: string; title: string }) => Promise<ActionResult<{ id: string; name: string }>>
  onAdded: (target: TargetOption) => void
}

const TEXT = {
  dashboard: {
    title: "Ajouter au tableau de bord",
    description: "Le graphique est recalculé sur la version courante des données à chaque ouverture du tableau de bord.",
    target: "Tableau de bord",
    create: "Nouveau tableau de bord…",
    newLabel: "Nom du nouveau tableau de bord",
    newDefault: "Tableau de bord principal",
    open: "Ouvrir les tableaux de bord",
  },
  report: {
    title: "Ajouter au rapport",
    description: "L'analyse et sa réponse rédigée sont ajoutées à la fin du rapport, avec le graphique.",
    target: "Rapport",
    create: "Nouveau rapport…",
    newLabel: "Nom du nouveau rapport",
    newDefault: "Rapport d'analyse",
    open: "Ouvrir les rapports",
  },
} as const

/** Choix (ou création) du tableau de bord / rapport de destination. */
export function AddToDialog(props: Props) {
  const t = TEXT[props.kind]
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t.title}</DialogTitle>
          <DialogDescription>{t.description}</DialogDescription>
        </DialogHeader>
        <AddToForm {...props} />
      </DialogContent>
    </Dialog>
  )
}

/** Formulaire monté à chaque ouverture : son état repart des valeurs par défaut. */
function AddToForm({ onOpenChange, kind, targets, defaultTitle, href, submit, onAdded }: Props) {
  const t = TEXT[kind]
  const [target, setTarget] = useState<string>(targets[0]?.id ?? NEW)
  const [newName, setNewName] = useState<string>(t.newDefault)
  const [title, setTitle] = useState(defaultTitle)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    start(async () => {
      const res = await submit({
        targetId: target === NEW ? null : target,
        newName: target === NEW ? newName : undefined,
        title,
      })
      if (!res.ok) {
        setError(res.error)
        return
      }
      if (res.data) onAdded(res.data)
      onOpenChange(false)
      toast.success(res.message ?? "Ajouté.", {
        action: {
          label: "Ouvrir",
          onClick: () => window.location.assign(href),
        },
      })
    })
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor={`${kind}-target`}>{t.target}</Label>
        <NativeSelect id={`${kind}-target`} value={target} onChange={(e) => setTarget(e.target.value)} className="w-full">
          {targets.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
          <option value={NEW}>{t.create}</option>
        </NativeSelect>
      </div>
      {target === NEW && (
        <div className="space-y-1.5">
          <Label htmlFor={`${kind}-new`}>{t.newLabel}</Label>
          <Input id={`${kind}-new`} value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={200} required />
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor={`${kind}-title`}>Titre de l&apos;élément</Label>
        <Input id={`${kind}-title`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Link href={href} className="mr-auto self-center text-sm text-muted-foreground hover:text-foreground">
          {t.open}
        </Link>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
          Annuler
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Ajout…" : "Ajouter"}
        </Button>
      </DialogFooter>
    </form>
  )
}
