"use client"

import { Fragment, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { ArrowRightIcon, EyeIcon, EyeOffIcon, Loader2Icon, PencilIcon, PlusIcon, RefreshCwIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { draftStoryAction, saveStoryAction } from "@/app/(app)/projets/[projectId]/tableaux-de-bord/story-actions"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import type { DashboardStory, StoryPoint } from "@/lib/dashboard-story"
import { cn } from "@/lib/utils"

/** Une partie numérotée : la marge porte le numéro et le titre, la colonne porte le texte. */
function Part({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-x-10 gap-y-3 border-t py-7 first:border-t-0 lg:grid-cols-[13rem_minmax(0,1fr)]">
      <div className="flex items-baseline gap-3 lg:block">
        <p className="text-sm font-medium text-muted-foreground tabular-nums">{n}</p>
        <h3 className="text-base font-semibold tracking-tight text-balance lg:mt-1">{title}</h3>
      </div>
      <div className="min-w-0 space-y-5">{children}</div>
    </section>
  )
}

function Points({ items }: { items: StoryPoint[] }) {
  return (
    <dl className="grid gap-x-10 gap-y-5 md:grid-cols-2">
      {items.map((p, i) => (
        <div key={i}>
          <dt className="text-sm font-semibold text-pretty">{p.title}</dt>
          {p.text && <dd className="mt-1 text-sm leading-relaxed text-pretty text-muted-foreground">{p.text}</dd>}
        </div>
      ))}
    </dl>
  )
}

function Reliability({ before, after }: { before: number | null; after: number | null }) {
  if (after === null) return null
  const improved = before !== null && Math.round(after) !== Math.round(before)
  const value = Math.round(after)
  return (
    <div className="max-w-md">
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <span className="text-muted-foreground">Fiabilité des données, sur 100</span>
        <span className="flex items-center gap-1.5 font-semibold tabular-nums">
          {improved && (
            <>
              <span className="font-normal text-muted-foreground">{Math.round(before as number)}</span>
              <ArrowRightIcon className="size-3.5 text-muted-foreground" aria-label="puis" />
            </>
          )}
          {value}
        </span>
      </div>
      <div className="relative mt-2 h-1.5 rounded-full bg-muted" aria-hidden>
        <div className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
        {improved && <div className="absolute -inset-y-1 w-0.5 rounded bg-foreground" style={{ left: `${Math.max(0, Math.min(100, Math.round(before as number)))}%` }} />}
      </div>
    </div>
  )
}

/** Présentation lue avant les graphiques : contexte, données, problèmes, solutions, messages clés. */
export function StoryBody({ story }: { story: DashboardStory }) {
  const parts: { title: string; body: React.ReactNode }[] = []
  if (story.context) parts.push({ title: "Le contexte", body: <p className="max-w-3xl text-lg leading-relaxed text-pretty whitespace-pre-line">{story.context}</p> })
  if (story.data || story.facts.length)
    parts.push({
      title: "Les données étudiées",
      body: (
        <>
          {story.data && <p className="max-w-3xl leading-relaxed text-pretty whitespace-pre-line">{story.data}</p>}
          {story.facts.length > 0 && (
            <dl className="flex flex-wrap gap-x-10 gap-y-4">
              {story.facts.map((f) => (
                <div key={f.label} className="flex flex-col-reverse">
                  <dt className="text-xs text-muted-foreground">{f.label}</dt>
                  <dd className="text-2xl font-semibold tracking-tight">{f.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </>
      ),
    })
  if (story.problems_intro || story.problems.length)
    parts.push({
      title: "Ce qui n'allait pas",
      body: (
        <>
          {story.problems_intro && <p className="max-w-3xl leading-relaxed text-pretty">{story.problems_intro}</p>}
          {story.problems.length > 0 && <Points items={story.problems} />}
        </>
      ),
    })
  if (story.solutions_intro || story.solutions.length)
    parts.push({
      title: "Ce qui a été fait",
      body: (
        <>
          {story.solutions_intro && <p className="max-w-3xl leading-relaxed text-pretty">{story.solutions_intro}</p>}
          {story.solutions.length > 0 && <Points items={story.solutions} />}
          <Reliability before={story.score_before} after={story.score_after} />
        </>
      ),
    })
  if (story.messages.length || story.limits)
    parts.push({
      title: "Ce qu'il faut retenir",
      body: (
        <>
          {story.messages.length > 0 && (
            <ol className="divide-y">
              {story.messages.map((m, i) => (
                <li key={i} className="py-4 first:pt-0 last:pb-0">
                  <p className="text-xl leading-snug font-semibold tracking-tight text-balance">{m.title}</p>
                  {m.text && <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-pretty text-muted-foreground">{m.text}</p>}
                </li>
              ))}
            </ol>
          )}
          {story.limits && (
            <p className="max-w-3xl border-l-2 pl-4 text-sm leading-relaxed text-pretty text-muted-foreground">
              <span className="font-medium text-foreground">À garder en tête. </span>
              {story.limits}
            </p>
          )}
        </>
      ),
    })
  return (
    <article className="rounded-xl border bg-card px-5 sm:px-8" aria-label="Présentation pour la direction">
      {parts.map((p, i) => (
        <Part key={p.title} n={i + 1} title={p.title}>
          {p.body}
        </Part>
      ))}
    </article>
  )
}

/** Titre qui sépare la présentation des graphiques. */
export function ResultsHeading() {
  return (
    <div className="pt-4">
      <h3 className="text-xl font-semibold tracking-tight">Le tableau de bord</h3>
      <p className="mt-1 text-sm text-muted-foreground">Les chiffres en détail. Les filtres ci-dessous s&apos;appliquent aux graphiques, pas au texte.</p>
    </div>
  )
}

function PointsEditor({ legend, items, onChange }: { legend: string; items: StoryPoint[]; onChange: (items: StoryPoint[]) => void }) {
  const set = (i: number, patch: Partial<StoryPoint>) => onChange(items.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  return (
    <fieldset className="space-y-3">
      <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
      {items.map((p, i) => (
        <div key={i} className="flex gap-2">
          <div className="grid flex-1 gap-1.5">
            <Input aria-label={`${legend} : titre ${i + 1}`} value={p.title} maxLength={200} placeholder="Titre" onChange={(e) => set(i, { title: e.target.value })} />
            <Textarea aria-label={`${legend} : texte ${i + 1}`} value={p.text} maxLength={1200} placeholder="Explication" onChange={(e) => set(i, { text: e.target.value })} />
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label={`Retirer « ${p.title || "ce point"} »`} onClick={() => onChange(items.filter((_, j) => j !== i))}>
            <Trash2Icon />
          </Button>
        </div>
      ))}
      {items.length < 10 && (
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...items, { title: "", text: "" }])}>
          <PlusIcon data-icon="inline-start" />
          Ajouter un point
        </Button>
      )}
    </fieldset>
  )
}

function StoryEditor({ story, saving, onSave, onClose }: { story: DashboardStory; saving: boolean; onSave: (s: DashboardStory) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(story)
  const field = (key: "context" | "data" | "problems_intro" | "solutions_intro" | "limits", label: string, max: number) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`story-${key}`}>{label}</Label>
      <Textarea id={`story-${key}`} value={draft[key]} maxLength={max} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
    </div>
  )
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        const clean = (list: StoryPoint[]) => list.filter((p) => p.title.trim() || p.text.trim())
        const next = { ...draft, problems: clean(draft.problems), solutions: clean(draft.solutions), messages: clean(draft.messages), edited: true }
        if ([...next.problems, ...next.solutions, ...next.messages].some((p) => !p.title.trim())) {
          toast.error("Donnez un titre à chaque point.")
          return
        }
        onSave(next)
      }}
    >
      <DialogHeader>
        <DialogTitle>Modifier la présentation</DialogTitle>
        <DialogDescription>Écrivez avec vos mots. Un champ laissé vide n&apos;apparaît pas.</DialogDescription>
      </DialogHeader>
      {field("context", "Le contexte", 3000)}
      {field("data", "Les données étudiées", 3000)}
      {field("problems_intro", "Ce qui n'allait pas : introduction", 1500)}
      <PointsEditor legend="Problèmes trouvés" items={draft.problems} onChange={(problems) => setDraft({ ...draft, problems })} />
      {field("solutions_intro", "Ce qui a été fait : introduction", 1500)}
      <PointsEditor legend="Solutions appliquées" items={draft.solutions} onChange={(solutions) => setDraft({ ...draft, solutions })} />
      <PointsEditor legend="Ce qu'il faut retenir" items={draft.messages} onChange={(messages) => setDraft({ ...draft, messages })} />
      {field("limits", "À garder en tête", 2000)}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
          Annuler
        </Button>
        <Button type="submit" disabled={saving}>
          {saving && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
          Enregistrer
        </Button>
      </DialogFooter>
    </form>
  )
}

export function StoryPanel({ dashboardId, story: initial, currentVersionId, editable }: { dashboardId: string; story: DashboardStory | null; currentVersionId: string | null; editable: boolean }) {
  const router = useRouter()
  const [story, setStory] = useState(initial)
  const [editorOpen, setEditorOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [busy, start] = useTransition()

  function draft() {
    setConfirmOpen(false)
    start(async () => {
      const res = await draftStoryAction(dashboardId)
      if (!res.ok || !res.data) {
        toast.error(res.ok ? "La présentation n'a pas pu être rédigée." : res.error)
        return
      }
      setStory(res.data)
      toast.success(res.message ?? "Présentation rédigée.")
      router.refresh()
    })
  }

  function save(next: DashboardStory) {
    start(async () => {
      const res = await saveStoryAction(dashboardId, next)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setStory(next)
      setEditorOpen(false)
      toast.success(res.message ?? "Présentation enregistrée.")
    })
  }

  if (!story) {
    if (!editable) return null
    return (
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-dashed px-5 py-4">
        <div className="max-w-2xl">
          <p className="text-sm font-medium">Présenter ces chiffres à la direction</p>
          <p className="mt-0.5 text-sm text-muted-foreground">Une introduction rédigée automatiquement : le contexte, les données, les problèmes trouvés, les solutions appliquées et les messages à retenir.</p>
        </div>
        <Button variant="outline" className="h-9" onClick={draft} disabled={busy}>
          {busy ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <PencilIcon data-icon="inline-start" />}
          {busy ? "Rédaction…" : "Rédiger la présentation"}
        </Button>
      </div>
    )
  }
  if (!story.visible && !editable) return null

  const stale = editable && currentVersionId !== null && story.version_id !== null && story.version_id !== currentVersionId
  const actions = [
    { label: "Modifier le texte", icon: PencilIcon, onClick: () => setEditorOpen(true) },
    { label: busy ? "Rédaction…" : "Réécrire", icon: RefreshCwIcon, onClick: () => (story.edited ? setConfirmOpen(true) : draft()) },
    { label: story.visible ? "Masquer" : "Afficher", icon: story.visible ? EyeOffIcon : EyeIcon, onClick: () => save({ ...story, visible: !story.visible }) },
  ]
  return (
    <div className="space-y-2">
      {editable && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className={cn("text-xs text-muted-foreground", stale && "font-medium text-foreground")}>
            {stale ? "Les données ont changé depuis la rédaction : réécrivez la présentation pour la mettre à jour." : story.visible ? "" : "La présentation est masquée. Vos lecteurs ne voient que les graphiques."}
          </p>
          <div className="flex items-center gap-1">
            {actions.map(({ label, icon: Icon, onClick }) => (
              <Button key={label} variant="ghost" size="sm" onClick={onClick} disabled={busy}>
                <Icon data-icon="inline-start" className={cn(label === "Rédaction…" && "animate-spin")} />
                {label}
              </Button>
            ))}
          </div>
        </div>
      )}
      {story.visible && (
        <Fragment>
          <StoryBody story={story} />
          <ResultsHeading />
        </Fragment>
      )}

      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">{editorOpen && <StoryEditor story={story} saving={busy} onSave={save} onClose={() => setEditorOpen(false)} />}</DialogContent>
      </Dialog>
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Réécrire la présentation ?</DialogTitle>
            <DialogDescription>Vos modifications seront remplacées par un nouveau texte. Pour les garder, enregistrez d&apos;abord une version du tableau de bord.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Annuler
            </Button>
            <Button onClick={draft}>Réécrire</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
