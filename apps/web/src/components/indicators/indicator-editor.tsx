"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Loader2Icon, SparklesIcon } from "lucide-react"
import { toast } from "sonner"

import { type DescribedIndicator, describeIndicatorAction, saveIndicatorAction } from "@/app/(app)/projets/[projectId]/indicateurs/actions"
import { Field, FormAlert } from "@/components/forms/field"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import type { Direction, IndicatorFormat } from "./format"
import { type ColumnMeta, type IndicatorSpec, emptySpec, specError } from "./plan-builder"
import { SpecFields } from "./spec-fields"

export type DatasetOption = { id: string; name: string; columns: ColumnMeta[] }

export type EditableIndicator = {
  id: string
  name: string
  dataset_id: string
  spec: IndicatorSpec | null
  format: IndicatorFormat
  unit: string | null
  target: number | null
  direction: Direction
  green: number | null
  orange: number | null
  description: string | null
  isLibrary: boolean
}

function parseNum(s: string): number | null {
  const t = s.trim().replace(/\s/g, "").replace(",", ".")
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : NaN
}
const numText = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n).replace(".", ","))

export function IndicatorEditorDialog({
  open,
  onOpenChange,
  projectId,
  datasets,
  initial,
  defaultCurrency,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  projectId: string
  datasets: DatasetOption[]
  initial?: EditableIndicator | null
  defaultCurrency?: string
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        {open && <EditorForm projectId={projectId} datasets={datasets} initial={initial ?? null} defaultCurrency={defaultCurrency} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function EditorForm({
  projectId,
  datasets,
  initial,
  defaultCurrency,
  onDone,
}: {
  projectId: string
  datasets: DatasetOption[]
  initial: EditableIndicator | null
  defaultCurrency?: string
  onDone: () => void
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [name, setName] = useState(initial?.name ?? "")
  const [datasetId, setDatasetId] = useState(initial?.dataset_id ?? datasets[0]?.id ?? "")
  const [redefine, setRedefine] = useState(!initial || Boolean(initial.spec))
  const [spec, setSpec] = useState<IndicatorSpec>(initial?.spec ?? emptySpec())
  const [format, setFormat] = useState<IndicatorFormat>(initial?.format ?? "nombre")
  const [unit, setUnit] = useState(initial?.unit ?? "")
  const [target, setTarget] = useState(numText(initial?.target))
  const [direction, setDirection] = useState<Direction>(initial?.direction ?? "higher_is_better")
  const [green, setGreen] = useState(numText(initial?.green))
  const [orange, setOrange] = useState(numText(initial?.orange))
  const [description, setDescription] = useState(initial?.description ?? "")
  const [aiText, setAiText] = useState("")
  const [aiProposal, setAiProposal] = useState<DescribedIndicator | null>(null)
  const [aiPending, startAi] = useTransition()

  const dataset = datasets.find((d) => d.id === datasetId)
  const columns = dataset?.columns ?? []

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setFieldErrors({})
    const nums = { target: parseNum(target), green: parseNum(green), orange: parseNum(orange) }
    const bad = Object.entries(nums).filter(([, v]) => Number.isNaN(v))
    if (bad.length) {
      setFieldErrors(Object.fromEntries(bad.map(([k]) => [k, "Saisissez un nombre (ex. 80 ou 12,5)."])))
      return
    }
    if (!name.trim()) {
      setFieldErrors({ name: "Donnez un nom à l'indicateur." })
      return
    }
    if (redefine && !aiProposal) {
      const err = specError(spec, columns)
      if (err) {
        setError(err)
        return
      }
    }
    start(async () => {
      const res = await saveIndicatorAction(projectId, {
        id: initial?.id ?? null,
        name,
        dataset_id: datasetId,
        spec: redefine && !aiProposal ? spec : null,
        plan: aiProposal?.plan ?? null,
        format,
        unit: unit || null,
        target: nums.target,
        direction,
        green: nums.green,
        orange: nums.orange,
        description: description || null,
      })
      if (!res.ok) {
        setError(res.error)
        setFieldErrors(res.fieldErrors ?? {})
        return
      }
      toast.success(res.message ?? "Indicateur enregistré.")
      onDone()
      router.refresh()
    })
  }

  const pctHint = format === "pourcentage" ? " En %, ex. 80 pour 80 %." : ""
  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>{initial ? "Modifier l'indicateur" : "Nouvel indicateur personnalisé"}</DialogTitle>
        <DialogDescription>Définissez le calcul sans écrire de code : mesure, filtre, désagrégation et période, puis la cible et les seuils d&apos;alerte.</DialogDescription>
      </DialogHeader>
      <FormAlert message={error} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="ind-name" label="Nom de l'indicateur" error={fieldErrors.name}>
          <Input id="ind-name" className="h-9" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} placeholder="Ex. Chiffre d'affaires mensuel" />
        </Field>
        <Field id="ind-dataset" label="Jeu de données">
          <NativeSelect
            id="ind-dataset"
            className="[&_select]:h-9"
            value={datasetId}
            disabled={Boolean(initial) && !redefine}
            onChange={(e) => {
              setDatasetId(e.target.value)
              setSpec(emptySpec())
              setAiProposal(null)
            }}
          >
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>

      {!initial && !aiProposal && (
        <div className="grid gap-2 rounded-lg border border-dashed bg-muted/20 p-3">
          <label htmlFor="ind-ai" className="flex items-center gap-1.5 text-sm font-medium">
            <SparklesIcon className="size-4 text-brand" />
            Décrire l&apos;indicateur en français (optionnel)
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Textarea
              id="ind-ai"
              rows={2}
              maxLength={1000}
              value={aiText}
              onChange={(e) => setAiText(e.target.value)}
              placeholder="Ex. Part des femmes parmi les bénéficiaires, par région"
              className="min-h-0 flex-1"
            />
            <Button
              type="button"
              variant="outline"
              className="h-9 self-start"
              disabled={aiPending || aiText.trim().length < 3 || !datasetId}
              onClick={() =>
                startAi(async () => {
                  setError(null)
                  const res = await describeIndicatorAction(projectId, datasetId, aiText)
                  if (!res.ok) {
                    setError(res.error)
                    return
                  }
                  if (!res.data) return
                  setAiProposal(res.data)
                  setName(res.data.name)
                  setFormat(res.data.format)
                  setUnit(res.data.unit ?? "")
                })
              }
            >
              {aiPending ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <SparklesIcon data-icon="inline-start" />}
              Proposer une définition
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">L&apos;IA ne reçoit que la structure du fichier et des statistiques agrégées, jamais vos lignes de données.</p>
        </div>
      )}

      {aiProposal ? (
        <div className="grid gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
          <p className="flex items-center gap-1.5 font-medium">
            <SparklesIcon className="size-4 text-brand" />
            Définition proposée par l&apos;IA — vérifiez-la avant d&apos;enregistrer
          </p>
          <p className="text-muted-foreground">{aiProposal.explanation}</p>
          {aiProposal.preview?.summary && <p>Aperçu : {aiProposal.preview.summary}</p>}
          <div>
            <Button type="button" variant="ghost" size="sm" onClick={() => setAiProposal(null)}>
              Utiliser l&apos;éditeur guidé à la place
            </Button>
          </div>
        </div>
      ) : redefine ? (
        <SpecFields idPrefix="ind" columns={columns} spec={spec} onChange={setSpec} />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 px-3 py-2.5 text-sm">
          <span className="text-muted-foreground">Calcul issu de la bibliothèque d&apos;indicateurs. Vous pouvez modifier le nom, le format, la cible et les seuils.</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setRedefine(true)
              setSpec(emptySpec())
            }}
          >
            Redéfinir le calcul
          </Button>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="ind-format" label="Format">
          <NativeSelect
            id="ind-format"
            className="[&_select]:h-9"
            value={format}
            onChange={(e) => {
              const f = e.target.value as IndicatorFormat
              setFormat(f)
              if (f === "monnaie" && !unit && defaultCurrency) setUnit(defaultCurrency)
            }}
          >
            <option value="nombre">Nombre</option>
            <option value="pourcentage">Pourcentage</option>
            <option value="monnaie">Monnaie</option>
          </NativeSelect>
        </Field>
        <Field id="ind-unit" label="Unité (facultatif)" error={fieldErrors.unit}>
          <Input id="ind-unit" className="h-9" value={unit} maxLength={40} onChange={(e) => setUnit(e.target.value)} placeholder="Ex. GNF, personnes, kg" disabled={format === "pourcentage"} />
        </Field>
        <Field id="ind-target" label="Cible (facultatif)" error={fieldErrors.target} hint={pctHint || undefined}>
          <Input id="ind-target" className="h-9" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Ex. 1 000 000" />
        </Field>
      </div>

      <fieldset className="grid gap-3 rounded-lg border p-3">
        <legend className="px-1 text-sm font-medium">Seuils d&apos;alerte (facultatif)</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="ind-direction" label="Sens">
            <NativeSelect id="ind-direction" className="[&_select]:h-9" value={direction} onChange={(e) => setDirection(e.target.value as Direction)}>
              <option value="higher_is_better">Plus c&apos;est haut, mieux c&apos;est</option>
              <option value="lower_is_better">Plus c&apos;est bas, mieux c&apos;est</option>
            </NativeSelect>
          </Field>
          <Field id="ind-green" label="Vert à partir de" error={fieldErrors.green}>
            <Input id="ind-green" className="h-9" inputMode="decimal" value={green} onChange={(e) => setGreen(e.target.value)} />
          </Field>
          <Field id="ind-orange" label="Orange à partir de" error={fieldErrors.orange}>
            <Input id="ind-orange" className="h-9" inputMode="decimal" value={orange} onChange={(e) => setOrange(e.target.value)} />
          </Field>
        </div>
        <p className="text-xs text-muted-foreground">
          En dessous du seuil orange (ou au-dessus si « plus c&apos;est bas, mieux c&apos;est »), l&apos;indicateur passe au rouge. Sans seuils, la couleur est calculée par rapport à la cible.{pctHint}
        </p>
      </fieldset>

      <Field id="ind-desc" label="Description (facultatif)">
        <Textarea id="ind-desc" rows={2} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="À quoi sert cet indicateur, comment le lire." />
      </Field>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone} disabled={pending}>
          Annuler
        </Button>
        <Button type="submit" disabled={pending || !datasetId}>
          {pending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
          {pending ? "Vérification…" : "Enregistrer"}
        </Button>
      </DialogFooter>
    </form>
  )
}
