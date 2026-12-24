"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { LayoutDashboardIcon, Loader2Icon, PlusIcon, SparklesIcon } from "lucide-react"
import { toast } from "sonner"

import { createDashboardAction } from "@/app/(app)/projets/[projectId]/tableaux-de-bord/actions"
import { Field, FormAlert } from "@/components/forms/field"
import { ProposalChecklist, useProposals } from "@/components/indicators/propose-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { cn } from "@/lib/utils"

export type IndicatorPick = { id: string; name: string; dataset_id: string }

/** Création d'un tableau de bord : vide, ou généré automatiquement à partir d'indicateurs choisis. */
export function CreateDashboardDialog({
  projectId,
  datasets,
  indicators,
  label = "Nouveau tableau de bord",
  variant = "default",
}: {
  projectId: string
  datasets: { id: string; name: string }[]
  indicators: IndicatorPick[]
  label?: string
  variant?: "default" | "outline"
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [mode, setMode] = useState<"auto" | "empty">(datasets.length ? "auto" : "empty")
  const [datasetId, setDatasetId] = useState(datasets[0]?.id ?? "")
  const [pickedIndicators, setPickedIndicators] = useState<Set<string> | null>(null)
  const [pickedKeys, setPickedKeys] = useState<Set<string> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const datasetIndicators = indicators.filter((i) => i.dataset_id === datasetId)
  const { loading, items, error: loadError } = useProposals(projectId, datasetId, open && mode === "auto")
  const fresh = items.filter((p) => !p.already)
  const selectedIndicators = pickedIndicators ?? new Set(datasetIndicators.map((i) => i.id))
  // Graphiques choisis par le moteur pour leur variété (évolution, part, classement, croisement…).
  const featured = fresh.filter((p) => p.featured !== null).sort((a, b) => (a.featured ?? 0) - (b.featured ?? 0))
  const charts = featured.length ? featured : fresh.filter((p) => !p.scalar).slice(0, 6)
  // Par défaut : 4 chiffres clés et 6 graphiques proposés si aucun indicateur n'existe encore.
  const selectedKeys =
    pickedKeys ??
    new Set(
      datasetIndicators.length
        ? []
        : [...fresh.filter((p) => p.scalar).slice(0, 4), ...charts].map((p) => p.key)
    )

  function reset() {
    setName("")
    setPickedIndicators(null)
    setPickedKeys(null)
    setError(null)
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const source = datasets.find((d) => d.id === datasetId)?.name
    const title = name.trim() || (mode === "auto" && source ? `Tableau de bord : ${source}` : "")
    if (!title) return setError("Donnez un nom au tableau de bord.")
    start(async () => {
      const res = await createDashboardAction(projectId, {
        name: title,
        mode,
        dataset_id: mode === "auto" ? datasetId : null,
        indicator_ids: mode === "auto" ? [...selectedIndicators] : [],
        proposal_keys: mode === "auto" ? [...selectedKeys] : [],
      })
      if (!res.ok || !res.data) {
        setError(res.ok ? "Le tableau de bord n'a pas pu être créé." : res.error)
        return
      }
      toast.success(res.message ?? "Tableau de bord créé.")
      setOpen(false)
      reset()
      router.push(`/projets/${projectId}/tableaux-de-bord/${res.data.id}`)
    })
  }

  const count = selectedIndicators.size + selectedKeys.size
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (!o) reset()
      }}
    >
      <DialogTrigger render={<Button variant={variant} className="h-9" />}>
        <PlusIcon data-icon="inline-start" />
        {label}
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>Nouveau tableau de bord</DialogTitle>
            <DialogDescription>Générez-le automatiquement à partir des indicateurs choisis, puis personnalisez-le librement.</DialogDescription>
          </DialogHeader>
          <FormAlert message={error ?? (mode === "auto" ? loadError : null)} />
          <Field id="dash-name" label="Nom">
            <Input id="dash-name" className="h-9" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} placeholder="Ex. Suivi mensuel des ventes" autoFocus />
          </Field>

          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Mode de création">
            {(
              [
                ["auto", SparklesIcon, "Générer automatiquement", "Présentation rédigée pour la direction, chiffres clés et graphiques."],
                ["empty", LayoutDashboardIcon, "Tableau vide", "Vous ajoutez les éléments un par un."],
              ] as const
            ).map(([key, Icon, title, desc]) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={mode === key}
                disabled={key === "auto" && !datasets.length}
                onClick={() => setMode(key)}
                className={cn(
                  "flex items-start gap-3 rounded-lg border p-3 text-left transition-colors disabled:opacity-50",
                  mode === key ? "border-primary/50 bg-primary/5 ring-1 ring-primary/20" : "hover:bg-muted/50"
                )}
              >
                <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <span>
                  <span className="block text-sm font-medium">{title}</span>
                  <span className="block text-xs text-muted-foreground">{desc}</span>
                </span>
              </button>
            ))}
          </div>

          {mode === "auto" && (
            <>
              {datasets.length > 1 && (
                <Field id="dash-dataset" label="Jeu de données">
                  <NativeSelect
                    id="dash-dataset"
                    className="[&_select]:h-9"
                    value={datasetId}
                    onChange={(e) => {
                      setDatasetId(e.target.value)
                      setPickedIndicators(null)
                      setPickedKeys(null)
                    }}
                  >
                    {datasets.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
              )}
              {datasetIndicators.length > 0 && (
                <fieldset className="space-y-1.5">
                  <legend className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Indicateurs du projet</legend>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {datasetIndicators.map((i) => {
                      const on = selectedIndicators.has(i.id)
                      return (
                        <label key={i.id} className={cn("flex items-center gap-2 rounded-lg border px-3 py-2 text-sm", on ? "border-primary/40 bg-primary/5" : "hover:bg-muted/50")}>
                          <input
                            type="checkbox"
                            className="size-4 accent-primary"
                            checked={on}
                            onChange={(e) => {
                              const next = new Set(selectedIndicators)
                              if (e.target.checked) next.add(i.id)
                              else next.delete(i.id)
                              setPickedIndicators(next)
                            }}
                          />
                          <span className="truncate">{i.name}</span>
                        </label>
                      )
                    })}
                  </div>
                </fieldset>
              )}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Propositions de la bibliothèque</p>
                <ProposalChecklist items={items} selected={selectedKeys} onChange={setPickedKeys} loading={loading} hideSaved />
              </div>
            </>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Annuler
            </Button>
            <Button type="submit" disabled={pending || (mode === "auto" && count === 0)}>
              {pending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              {pending ? "Création…" : mode === "auto" ? `Générer (${count} élément${count > 1 ? "s" : ""})` : "Créer"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
