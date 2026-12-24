"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { ArrowDownIcon, ArrowUpIcon, EyeIcon, Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { deleteStoryAction, previewChapterAction, saveStoryAction } from "@/app/(app)/projets/[projectId]/recits/actions"
import type { WidgetOutcome } from "@/components/dashboards/types"
import { Field, FormAlert } from "@/components/forms/field"
import type { DatasetOption } from "@/components/indicators/indicator-editor"
import { type IndicatorSpec, emptySpec } from "@/components/indicators/plan-builder"
import { SpecFields } from "@/components/indicators/spec-fields"
import { ShareDialog, type ShareLinkView } from "@/components/share/share-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { chartGroups } from "@/components/analysis/chart-catalog"
import type { ChartType } from "@/components/analysis/types"
import { StoryView } from "./story-view"
import { type Chapter, MAX_CHAPTERS, type Story, TOKENS } from "./types"

type Props = {
  projectId: string
  story: Story
  results: Record<string, WidgetOutcome>
  editable: boolean
  datasets: DatasetOption[]
  links: ShareLinkView[]
}

export function StoryWorkspace({ projectId, story: saved, results: initial, editable, datasets, links }: Props) {
  const router = useRouter()
  const [story, setStory] = useState(saved)
  const [results, setResults] = useState(initial)
  const [editing, setEditing] = useState(editable && saved.chapters.length === 0)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const patch = (id: string, p: Partial<Chapter>) => setStory((s) => ({ ...s, chapters: s.chapters.map((c) => (c.id === id ? { ...c, ...p } : c)) }))
  const move = (i: number, by: number) =>
    setStory((s) => {
      const chapters = [...s.chapters]
      const [c] = chapters.splice(i, 1)
      chapters.splice(i + by, 0, c)
      return { ...s, chapters }
    })

  function save() {
    setError(null)
    start(async () => {
      const res = await saveStoryAction(projectId, story)
      if (!res.ok) return setError(res.error)
      toast.success(res.message)
      setEditing(false)
      router.refresh()
    })
  }

  function remove() {
    if (!window.confirm(`Supprimer définitivement le récit « ${story.title} » ?`)) return
    start(async () => {
      const res = await deleteStoryAction(projectId, story.id)
      if (!res.ok) return setError(res.error)
      router.push(`/projets/${projectId}/recits`)
    })
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="min-w-0 text-2xl font-semibold tracking-tight">{story.title}</h1>
        {editable && (
          <div className="flex flex-wrap gap-2">
            {editing ? (
              <Button variant="outline" className="h-9" onClick={() => setEditing(false)}>
                <EyeIcon data-icon="inline-start" />
                Aperçu
              </Button>
            ) : (
              <>
                <Button variant="outline" className="h-9" onClick={() => setEditing(true)}>
                  <PencilIcon data-icon="inline-start" />
                  Modifier
                </Button>
                <ShareDialog target={{ type: "story", id: story.id }} links={links} what="ce récit" />
              </>
            )}
            {story !== saved && (
              <Button className="h-9" onClick={save} disabled={pending}>
                {pending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
                Enregistrer
              </Button>
            )}
          </div>
        )}
      </div>
      <FormAlert message={error} />

      {!editing ? (
        <StoryView story={story} results={results} />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-4 rounded-xl border bg-card p-5">
            <Field id="r-title" label="Titre du récit">
              <Input id="r-title" className="h-9" maxLength={200} value={story.title} onChange={(e) => setStory({ ...story, title: e.target.value })} />
            </Field>
            <Field id="r-intro" label="Introduction (facultatif)">
              <Textarea id="r-intro" rows={2} maxLength={2000} value={story.intro ?? ""} onChange={(e) => setStory({ ...story, intro: e.target.value || null })} />
            </Field>
          </div>
          {story.chapters.map((c, i) => (
            <ChapterEditor
              key={c.id}
              index={i}
              count={story.chapters.length}
              chapter={c}
              outcome={results[c.id]}
              projectId={projectId}
              datasets={datasets}
              onChange={(p) => patch(c.id, p)}
              onMove={(by) => move(i, by)}
              onRemove={() => setStory({ ...story, chapters: story.chapters.filter((x) => x.id !== c.id) })}
              onChart={(widget, outcome) => {
                patch(c.id, { widget, highlight: null })
                setResults((r) => ({ ...r, [c.id]: outcome }))
              }}
            />
          ))}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              variant="outline"
              className="h-9"
              disabled={story.chapters.length >= MAX_CHAPTERS}
              onClick={() => setStory({ ...story, chapters: [...story.chapters, { id: crypto.randomUUID(), title: `Chapitre ${story.chapters.length + 1}`, text: "", highlight: null, widget: null }] })}
            >
              <PlusIcon data-icon="inline-start" />
              Ajouter un chapitre
            </Button>
            <Button variant="ghost" className="h-9 text-destructive hover:text-destructive" onClick={remove} disabled={pending}>
              <Trash2Icon data-icon="inline-start" />
              Supprimer le récit
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

function ChapterEditor({
  index,
  count,
  chapter,
  outcome,
  projectId,
  datasets,
  onChange,
  onMove,
  onRemove,
  onChart,
}: {
  index: number
  count: number
  chapter: Chapter
  outcome?: WidgetOutcome
  projectId: string
  datasets: DatasetOption[]
  onChange: (p: Partial<Chapter>) => void
  onMove: (by: number) => void
  onRemove: () => void
  onChart: (widget: NonNullable<Chapter["widget"]>, outcome: WidgetOutcome) => void
}) {
  const id = `c-${chapter.id}`
  const result = outcome?.ok ? outcome.result : null
  const dim = result?.columns.find((c) => c.role === "dimension")
  const categories = dim ? [...new Set((result?.rows ?? []).map((r) => String(r[dim.key] ?? "—")))].slice(0, 100) : []
  return (
    <section className="grid gap-4 rounded-xl border bg-card p-5" aria-label={`Chapitre ${index + 1}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium text-muted-foreground">Chapitre {index + 1}</h2>
        <div className="flex gap-1">
          <Button variant="ghost" size="icon-sm" disabled={index === 0} onClick={() => onMove(-1)} aria-label="Monter le chapitre">
            <ArrowUpIcon />
          </Button>
          <Button variant="ghost" size="icon-sm" disabled={index === count - 1} onClick={() => onMove(1)} aria-label="Descendre le chapitre">
            <ArrowDownIcon />
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={onRemove} aria-label="Retirer le chapitre">
            <Trash2Icon />
          </Button>
        </div>
      </div>
      <Field id={`${id}-t`} label="Titre">
        <Input id={`${id}-t`} className="h-9" maxLength={200} value={chapter.title} onChange={(e) => onChange({ title: e.target.value })} />
      </Field>
      <Field id={`${id}-x`} label="Texte" hint="Insérez un repère pour qu'un chiffre du texte suive les données.">
        <Textarea id={`${id}-x`} rows={4} maxLength={4000} value={chapter.text} onChange={(e) => onChange({ text: e.target.value })} />
      </Field>
      <div className="flex flex-wrap gap-1.5">
        {TOKENS.map((t) => (
          <button
            key={t.token}
            type="button"
            title={t.label}
            onClick={() => onChange({ text: `${chapter.text}${chapter.text && !/\s$/.test(chapter.text) ? " " : ""}${t.token}` })}
            className="rounded-md border px-2 py-1 font-mono text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {t.token}
          </button>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="grid content-end gap-1.5">
          <span className="text-sm font-medium">Graphique</span>
          <ChartDialog projectId={projectId} datasets={datasets} current={chapter.widget?.config.title ?? null} onChart={onChart} />
        </div>
        {chapter.widget && (
          <Field id={`${id}-c`} label="Affichage">
            <NativeSelect id={`${id}-c`} className="[&_select]:h-9" value={chapter.widget.type} onChange={(e) => onChange({ widget: { ...chapter.widget!, type: e.target.value as ChartType } })}>
              <option value="auto">Automatique</option>
              {chartGroups().map((g) => (
                <optgroup key={g.group} label={g.group}>
                  {g.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </NativeSelect>
          </Field>
        )}
        {categories.length > 0 && (
          <Field id={`${id}-h`} label="Mettre en évidence">
            <NativeSelect id={`${id}-h`} className="[&_select]:h-9" value={chapter.highlight ?? ""} onChange={(e) => onChange({ highlight: e.target.value || null })}>
              <option value="">Rien</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
      </div>
    </section>
  )
}

function ChartDialog({
  projectId,
  datasets,
  current,
  onChart,
}: {
  projectId: string
  datasets: DatasetOption[]
  current: string | null
  onChart: (widget: NonNullable<Chapter["widget"]>, outcome: WidgetOutcome) => void
}) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState("")
  const [datasetId, setDatasetId] = useState(datasets[0]?.id ?? "")
  const [spec, setSpec] = useState<IndicatorSpec>({ ...emptySpec(), measure: "count" })
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    start(async () => {
      const res = await previewChapterAction(projectId, { dataset_id: datasetId, title, spec })
      if (!res.ok || !res.data) return setError(res.ok ? "Le graphique n'a pas pu être calculé." : res.error)
      onChart(res.data.widget, res.data.outcome)
      setOpen(false)
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" variant="outline" className="h-9 justify-start" />}>
        <span className="truncate">{current ? `Remplacer « ${current} »` : "Choisir un graphique"}</span>
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>Graphique du chapitre</DialogTitle>
            <DialogDescription>Il est recalculé sur la version courante des données à chaque lecture.</DialogDescription>
          </DialogHeader>
          <FormAlert message={error} />
          <Field id="cd-title" label="Titre du graphique">
            <Input id="cd-title" className="h-9" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          {datasets.length > 1 && (
            <Field id="cd-data" label="Jeu de données">
              <NativeSelect id="cd-data" className="[&_select]:h-9" value={datasetId} onChange={(e) => setDatasetId(e.target.value)}>
                {datasets.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
          <SpecFields idPrefix="cd" columns={datasets.find((d) => d.id === datasetId)?.columns ?? []} spec={spec} onChange={setSpec} showChart />
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              Utiliser ce graphique
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
