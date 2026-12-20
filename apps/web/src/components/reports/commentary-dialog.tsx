"use client"

import { useState, useTransition } from "react"
import { Loader2Icon, SparklesIcon } from "lucide-react"
import { toast } from "sonner"

import { Field, FormAlert } from "@/components/forms/field"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import type { ActionResult } from "@/lib/action-result"
import type { ReportCommentary, ReportSummary } from "./types"

const SOURCE_LABELS: Record<NonNullable<ReportCommentary["source"]>, string> = {
  ia: "Brouillon de l'IA",
  automatique: "Synthèse automatique",
  utilisateur: "Rédigé par l'équipe",
}

/**
 * Commentaires du rapport : résumé exécutif, points forts, points d'attention,
 * et commentaire de chaque analyse. L'IA propose un brouillon (résultats agrégés
 * uniquement) que l'utilisateur relit et modifie avant l'export.
 */
export function CommentaryDialog({
  open,
  onOpenChange,
  report,
  draft,
  save,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  report: ReportSummary
  draft: (reportId: string) => Promise<ActionResult<{ commentary: ReportCommentary; source: "ia" | "automatique" }>>
  save: (reportId: string, commentary: ReportCommentary, notes: Record<string, string>) => Promise<ActionResult>
}) {
  // Monté à l'ouverture (clé = rapport) : l'état part du commentaire enregistré.
  const saved = report.config.commentary
  const items = report.config.items ?? []
  const [summary, setSummary] = useState(saved?.summary ?? "")
  const [strengths, setStrengths] = useState(saved?.strengths ?? "")
  const [attention, setAttention] = useState(saved?.attention ?? "")
  const [source, setSource] = useState<ReportCommentary["source"]>(saved?.source)
  const [notes, setNotes] = useState<Record<string, string>>(() => Object.fromEntries(items.map((i) => [i.id, i.note ?? ""])))
  const [error, setError] = useState<string | null>(null)
  const [drafting, startDraft] = useTransition()
  const [saving, startSave] = useTransition()

  const onDraft = () =>
    startDraft(async () => {
      setError(null)
      const res = await draft(report.id)
      if (!res.ok) {
        setError(res.error)
        return
      }
      const c = res.data!.commentary
      setSummary(c.summary ?? "")
      setStrengths(c.strengths ?? "")
      setAttention(c.attention ?? "")
      setSource(res.data!.source)
      if (res.message) toast.info(res.message)
    })

  const onSave = () =>
    startSave(async () => {
      setError(null)
      const edited = source === "ia" || source === "automatique" ? source : "utilisateur"
      const res = await save(report.id, { summary, strengths, attention, source: edited }, notes)
      if (!res.ok) {
        setError(res.error)
        return
      }
      if (res.message) toast.success(res.message)
      onOpenChange(false)
    })

  const touched = () => {
    if (source && source !== "utilisateur") setSource("utilisateur")
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Commentaires du rapport</DialogTitle>
          <DialogDescription>
            Relisez et ajustez le texte avant de générer le fichier. L&apos;IA ne reçoit que des résultats agrégés : aucune ligne de
            données ni information personnelle.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <FormAlert message={error} />
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 p-3">
            <div className="text-sm">
              <p className="font-medium">Proposer une rédaction</p>
              <p className="text-xs text-muted-foreground">Tendances, points forts et points d&apos;attention à partir des indicateurs calculés.</p>
            </div>
            <Button type="button" variant="outline" className="h-9" onClick={onDraft} disabled={drafting || saving}>
              {drafting ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <SparklesIcon data-icon="inline-start" />}
              {drafting ? "Rédaction en cours…" : "Rédiger avec l'IA"}
            </Button>
          </div>
          {source && (
            <Badge variant={source === "ia" ? "data" : "secondary"} className="w-fit">
              {SOURCE_LABELS[source]}
            </Badge>
          )}
          <Field id="commentary-summary" label="Résumé exécutif" hint="Laissez vide pour une synthèse automatique.">
            <Textarea
              id="commentary-summary"
              rows={5}
              maxLength={4000}
              value={summary}
              onChange={(e) => {
                setSummary(e.target.value)
                touched()
              }}
              placeholder="Ce mois-ci, le chiffre d'affaires progresse de…"
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="commentary-strengths" label="Points forts" hint="Un point par ligne.">
              <Textarea
                id="commentary-strengths"
                rows={5}
                maxLength={4000}
                value={strengths}
                onChange={(e) => {
                  setStrengths(e.target.value)
                  touched()
                }}
              />
            </Field>
            <Field id="commentary-attention" label="Points d'attention" hint="Un point par ligne.">
              <Textarea
                id="commentary-attention"
                rows={5}
                maxLength={4000}
                value={attention}
                onChange={(e) => {
                  setAttention(e.target.value)
                  touched()
                }}
              />
            </Field>
          </div>
          {items.length > 0 && (
            <fieldset className="space-y-3">
              <legend className="text-sm font-medium">Commentaire de chaque analyse</legend>
              {items.map((i) => (
                <Field key={i.id} id={`note-${i.id}`} label={i.title}>
                  <Textarea
                    id={`note-${i.id}`}
                    rows={2}
                    maxLength={2000}
                    value={notes[i.id] ?? ""}
                    onChange={(e) => setNotes((n) => ({ ...n, [i.id]: e.target.value }))}
                    placeholder="Facultatif"
                  />
                </Field>
              ))}
            </fieldset>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" className="h-9" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button type="button" className="h-9" onClick={onSave} disabled={saving || drafting}>
            {saving && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
            {saving ? "Enregistrement…" : "Enregistrer les commentaires"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
