"use client"

import { useState, useTransition } from "react"
import { SheetIcon } from "lucide-react"
import { toast } from "sonner"

import { Field, FormAlert } from "@/components/forms/field"
import { SubmitButton } from "@/components/forms/submit-button"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { formatNumber } from "@/lib/format"
import { type SheetPreview, checkSheetAction, connectSheetAction } from "./sheet-actions"

/** Connexion d'une feuille Google Sheets partagée par lien : vérification puis import. */
export function SheetImportDialog({ projectId, disabled }: { projectId: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="outline" className="h-9" disabled={disabled} onClick={() => setOpen(true)}>
        <SheetIcon data-icon="inline-start" />
        Connecter Google Sheets
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg [&>*]:min-w-0">
          <DialogHeader>
            <DialogTitle>Connecter une feuille Google Sheets</DialogTitle>
            <DialogDescription>YomiReport relit la feuille, réapplique vos corrections et relance l&apos;audit quand elle change.</DialogDescription>
          </DialogHeader>
          <SheetForm projectId={projectId} close={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  )
}

function SheetForm({ projectId, close }: { projectId: string; close: () => void }) {
  const [link, setLink] = useState("")
  const [found, setFound] = useState<SheetPreview | null>(null)
  const [name, setName] = useState("")
  const [auto, setAuto] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    start(async () => {
      if (!found) {
        const res = await checkSheetAction(projectId, link)
        if (!res.ok) return setError(res.error)
        setFound(res.data!)
        setName(res.data!.title ?? "Feuille Google Sheets")
        return
      }
      const res = await connectSheetAction(projectId, { link, name, auto })
      if (!res.ok) return setError(res.error)
      toast.success(res.message)
      close()
    })
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <FormAlert message={error} />
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>Dans Google Sheets, cliquez sur « Partager ».</li>
        <li>Sous « Accès général », choisissez « Tous les utilisateurs disposant du lien », rôle « Lecteur ».</li>
        <li>Ouvrez l&apos;onglet voulu, puis copiez l&apos;adresse de la page.</li>
      </ol>
      <p className="rounded-lg border border-severity-major/30 bg-severity-major/5 p-3 text-sm">
        Avec ce partage, toute personne qui possède le lien peut lire la feuille. Évitez-le pour des données personnelles ou confidentielles : importez plutôt un fichier.
      </p>
      <Field id="sheet-link" label="Lien de la feuille">
        <Input
          id="sheet-link"
          type="url"
          className="h-9"
          value={link}
          placeholder="https://docs.google.com/spreadsheets/d/…"
          onChange={(e) => {
            setLink(e.target.value)
            setFound(null)
          }}
        />
      </Field>
      {found && (
        <>
          <p className="rounded-lg border bg-muted/30 p-3 text-sm" aria-live="polite">
            {formatNumber(found.rows)} lignes et {found.columns.length} colonnes trouvées : {found.columns.slice(0, 6).join(", ")}
            {found.columns.length > 6 ? "…" : "."}
          </p>
          <Field id="sheet-name" label="Nom du jeu de données">
            <Input id="sheet-name" className="h-9" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            Actualiser automatiquement une fois par jour
          </label>
        </>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" className="h-9" onClick={close}>
          Annuler
        </Button>
        <SubmitButton pending={pending} className="h-9">
          {found ? "Connecter la feuille" : "Vérifier le lien"}
        </SubmitButton>
      </DialogFooter>
    </form>
  )
}
