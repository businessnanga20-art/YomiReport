"use client"

import { useEffect, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Loader2Icon, SparklesIcon } from "lucide-react"
import { toast } from "sonner"

import { type ProposalItem, proposeIndicatorsAction, saveProposalsAction } from "@/app/(app)/projets/[projectId]/indicateurs/actions"
import { Field, FormAlert } from "@/components/forms/field"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { NativeSelect } from "@/components/ui/native-select"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { FORMAT_LABELS } from "./format"

/** Charge les propositions du moteur pour un jeu de données. */
export function useProposals(projectId: string, datasetId: string | null, enabled: boolean) {
  const [state, setState] = useState<{ key: string; items: ProposalItem[]; error: string | null } | null>(null)
  const key = `${datasetId}`
  useEffect(() => {
    if (!enabled || !datasetId) return
    let cancelled = false
    proposeIndicatorsAction(projectId, datasetId).then((res) => {
      if (cancelled) return
      setState({ key, items: res.ok ? res.data ?? [] : [], error: res.ok ? null : res.error })
    })
    return () => {
      cancelled = true
    }
  }, [projectId, datasetId, enabled, key])
  const ready = state?.key === key
  return { loading: enabled && Boolean(datasetId) && !ready, items: ready ? state.items : [], error: ready ? state.error : null }
}

/** Liste à cocher des propositions, groupées par thème. */
export function ProposalChecklist({
  items,
  selected,
  onChange,
  loading,
  hideSaved,
}: {
  items: ProposalItem[]
  selected: Set<string>
  onChange: (s: Set<string>) => void
  loading?: boolean
  hideSaved?: boolean
}) {
  if (loading) {
    return (
      <div className="space-y-2" aria-busy="true" aria-label="Recherche des indicateurs pertinents">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-12 rounded-lg" />
        ))}
      </div>
    )
  }
  const visible = hideSaved ? items.filter((i) => !i.already) : items
  if (!visible.length) {
    return <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">Aucune nouvelle proposition pour ce jeu de données.</p>
  }
  const groups = new Map<string, ProposalItem[]>()
  for (const i of visible) {
    const g = `${i.domain_label} — ${i.theme}`
    groups.set(g, [...(groups.get(g) ?? []), i])
  }
  const selectable = visible.filter((i) => !i.already)
  const allOn = selectable.length > 0 && selectable.every((i) => selected.has(i.key))
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          {selected.size} sélectionné(s) sur {selectable.length}
        </span>
        <button
          type="button"
          className="font-medium text-primary hover:underline"
          onClick={() => onChange(allOn ? new Set() : new Set(selectable.map((i) => i.key)))}
        >
          {allOn ? "Tout décocher" : "Tout cocher"}
        </button>
      </div>
      {[...groups.entries()].map(([group, list]) => (
        <fieldset key={group} className="space-y-1.5">
          <legend className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{group}</legend>
          {list.map((p) => {
            const checked = selected.has(p.key)
            return (
              <label
                key={p.key}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors",
                  checked ? "border-primary/40 bg-primary/5" : "hover:bg-muted/50",
                  p.already && "cursor-default opacity-60"
                )}
              >
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-primary"
                  checked={checked || p.already}
                  disabled={p.already}
                  onChange={(e) => {
                    const next = new Set(selected)
                    if (e.target.checked) next.add(p.key)
                    else next.delete(p.key)
                    onChange(next)
                  }}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                    {p.name}
                    {p.already && <Badge variant="outline">Déjà ajouté</Badge>}
                    {!p.scalar && <Badge variant="data">Graphique</Badge>}
                    {p.format !== "nombre" && <Badge variant="secondary">{FORMAT_LABELS[p.format]}</Badge>}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{p.description}</span>
                </span>
              </label>
            )
          })}
        </fieldset>
      ))}
    </div>
  )
}

export function ProposeDialog({ projectId, datasets }: { projectId: string; datasets: { id: string; name: string }[] }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [datasetId, setDatasetId] = useState(datasets[0]?.id ?? "")
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const { loading, items, error: loadError } = useProposals(projectId, datasetId, open)

  function save() {
    setError(null)
    start(async () => {
      const res = await saveProposalsAction(projectId, datasetId, [...selected])
      if (!res.ok) {
        setError(res.error)
        return
      }
      toast.success(res.message ?? "Indicateurs ajoutés.")
      setOpen(false)
      setSelected(new Set())
      router.refresh()
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        setError(null)
      }}
    >
      <DialogTrigger render={<Button variant="outline" className="h-9" disabled={!datasets.length} />}>
        <SparklesIcon data-icon="inline-start" />
        Proposer des indicateurs
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Indicateurs proposés</DialogTitle>
          <DialogDescription>
            À partir des colonnes reconnues et du domaine du projet, YomiReport propose les indicateurs pertinents de sa bibliothèque. Cochez ceux à suivre.
          </DialogDescription>
        </DialogHeader>
        {datasets.length > 1 && (
          <Field id="propose-dataset" label="Jeu de données">
            <NativeSelect
              id="propose-dataset"
              className="[&_select]:h-9"
              value={datasetId}
              onChange={(e) => {
                setDatasetId(e.target.value)
                setSelected(new Set())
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
        <FormAlert message={error ?? loadError} />
        <ProposalChecklist items={items} selected={selected} onChange={setSelected} loading={loading} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
            Annuler
          </Button>
          <Button type="button" onClick={save} disabled={pending || selected.size === 0}>
            {pending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
            Ajouter {selected.size > 0 ? `${selected.size} indicateur(s)` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
