"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { BookMarkedIcon, BotIcon, CalendarClockIcon, CopyIcon, MessageSquareTextIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { Field, FormAlert } from "@/components/forms/field"
import { SubmitButton } from "@/components/forms/submit-button"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import type { ActionResult } from "@/lib/action-result"
import { AGENT_TEMPLATES, type AgentTemplate, DEPTHS, FOCUS } from "@/lib/agent-templates"
import { cn } from "@/lib/utils"
import { copyAgentAction, deleteKnowledgeAction, saveAgentAction, saveContextAction } from "./actions"

export type AgentRow = Omit<AgentTemplate, "description" | "business_context"> & { description: string | null; business_context: string | null }
type Usage = Record<string, { name: string; projectId: string }[]>
export type ContextRow = { id: string; project_id: string | null; agent_id: string | null; kind: string; title: string; body: string }
type Project = { id: string; name: string }

const KINDS = [
  { value: "definition", label: "Définition", hint: "Ce que veut dire un mot ou un sigle dans votre organisation." },
  { value: "regle", label: "Règle de calcul", hint: "Ex. « Le chiffre d'affaires s'entend hors taxes, annulations exclues »." },
  { value: "document", label: "Document", hint: "Collez l'extrait utile d'une note ou d'une procédure." },
]
const NEW_AGENT: AgentRow = { id: "", name: "", description: "", instructions: "", business_context: "", depth: "equilibree", focus: "equilibre", checks: [], starters: [] }
const NEW_CONTEXT: ContextRow = { id: "", project_id: null, agent_id: null, kind: "definition", title: "", body: "" }

export function Knowledge({ agents, usage, entries, projects, readOnly }: { agents: AgentRow[]; usage: Usage; entries: ContextRow[]; projects: Project[]; readOnly: boolean }) {
  const [agent, setAgent] = useState<AgentRow | null>(null)
  const [use, setUse] = useState<AgentRow | null>(null)
  const [template, setTemplate] = useState<AgentTemplate | null>(null)
  const [entry, setEntry] = useState<ContextRow | null>(null)
  const [pending, start] = useTransition()
  const remove = (kind: "agents" | "context_entries", id: string, name: string) => {
    if (!window.confirm(`Supprimer « ${name} » ?`)) return
    start(async () => {
      const res = await deleteKnowledgeAction(kind, id)
      if (res.ok) toast.success(res.message)
      else toast.error(res.error)
    })
  }
  const copy = (from: { template: string } | { agent: string }) =>
    start(async () => {
      const res = await copyAgentAction(from)
      if (!res.ok) return void toast.error(res.error)
      toast.success(res.message)
      setTemplate(null)
    })
  const buttons = (edit: () => void, del: () => void, name: string, duplicate?: () => void) =>
    !readOnly && (
      <div className="flex shrink-0">
        {duplicate && (
          <Button variant="ghost" size="icon-sm" onClick={duplicate} disabled={pending} aria-label={`Dupliquer ${name}`}>
            <CopyIcon />
          </Button>
        )}
        <Button variant="ghost" size="icon-sm" onClick={edit} aria-label={`Modifier ${name}`}>
          <PencilIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={del} disabled={pending} aria-label={`Supprimer ${name}`}>
          <Trash2Icon />
        </Button>
      </div>
    )
  const addAgent = !readOnly && (
    <Button className="h-9" onClick={() => setAgent(NEW_AGENT)}>
      <PlusIcon data-icon="inline-start" />
      Nouvel agent
    </Button>
  )
  const addEntry = !readOnly && (
    <Button variant="outline" className="h-9" onClick={() => setEntry(NEW_CONTEXT)}>
      <PlusIcon data-icon="inline-start" />
      Ajouter au contexte
    </Button>
  )

  return (
    <div className="space-y-10">
      <section className="space-y-4" aria-labelledby="agents-t">
        <div className="flex items-center justify-between gap-3">
          <h2 id="agents-t" className="text-lg font-semibold tracking-tight">
            Mes agents
          </h2>
          {agents.length > 0 && addAgent}
        </div>
        {agents.length === 0 ? (
          <EmptyState icon={BotIcon} title="Aucun agent" description="Créez un assistant spécialisé : ses consignes, ses vérifications et ses questions toutes prêtes." action={addAgent} />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {agents.map((a) => (
              <li key={a.id} className="flex flex-col gap-4 rounded-xl border bg-card p-5 shadow-soft">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold">{a.name}</h3>
                    <p className="mt-1 line-clamp-3 text-sm text-muted-foreground">{a.description || a.instructions}</p>
                  </div>
                  {buttons(() => setAgent(a), () => remove("agents", a.id, a.name), a.name, () => copy({ agent: a.id }))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline">Réponse {label(DEPTHS, a.depth).toLowerCase()}</Badge>
                  <Badge variant="outline">{label(FOCUS, a.focus)}</Badge>
                </div>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-3">
                  <Button size="sm" onClick={() => setUse(a)}>
                    <MessageSquareTextIcon data-icon="inline-start" />
                    Utiliser
                  </Button>
                  {usage[a.id] && (
                    <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                      <CalendarClockIcon className="size-3.5 shrink-0" aria-hidden />
                      {usage[a.id].length > 1 ? (
                        `Utilisé dans ${usage[a.id].length} tâches`
                      ) : (
                        <Link href={`/projets/${usage[a.id][0].projectId}/taches`} className="truncate underline underline-offset-4">
                          {usage[a.id][0].name}
                        </Link>
                      )}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-4" aria-labelledby="tpl-t">
        <div>
          <h2 id="tpl-t" className="text-lg font-semibold tracking-tight">
            Modèles prêts à l&apos;emploi
          </h2>
          <p className="text-sm text-muted-foreground">Ajoutez un modèle à vos agents, puis adaptez-le à votre organisation.</p>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {AGENT_TEMPLATES.map((t) => (
            <li key={t.id} className="flex flex-col rounded-xl border bg-card p-5">
              <h3 className="font-semibold">{t.name}</h3>
              <p className="mt-1 flex-1 text-sm text-muted-foreground">{t.description}</p>
              <div className="mt-4 flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setTemplate(t)}>
                  Voir
                </Button>
                {!readOnly && (
                  <Button variant="ghost" size="sm" disabled={pending} onClick={() => copy({ template: t.id })} aria-label={`Ajouter ${t.name} à mes agents`}>
                    <PlusIcon data-icon="inline-start" />
                    Ajouter
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-4" aria-labelledby="ctx-t">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 id="ctx-t" className="text-lg font-semibold tracking-tight">
              Contexte métier
            </h2>
            <p className="text-sm text-muted-foreground">Votre vocabulaire et vos règles : l&apos;assistant les applique à chaque réponse.</p>
          </div>
          {entries.length > 0 && addEntry}
        </div>
        {entries.length === 0 ? (
          <EmptyState icon={BookMarkedIcon} title="Aucun contexte" description="Expliquez vos sigles et vos règles de calcul une seule fois." action={addEntry} />
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {entries.map((e) => (
              <li key={e.id} className="flex items-start gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {e.title}
                    <Badge variant="outline">{KINDS.find((k) => k.value === e.kind)?.label}</Badge>
                    {e.project_id && <Badge variant="secondary">{projects.find((p) => p.id === e.project_id)?.name ?? "Projet"}</Badge>}
                    {e.agent_id && <Badge variant="secondary">Agent : {agents.find((a) => a.id === e.agent_id)?.name}</Badge>}
                  </p>
                  <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{e.body}</p>
                </div>
                {buttons(() => setEntry(e), () => remove("context_entries", e.id, e.title), e.title)}
              </li>
            ))}
          </ul>
        )}
      </section>

      <FormDialog
        open={agent !== null}
        onClose={() => setAgent(null)}
        title={agent?.id ? "Modifier l'agent" : "Nouvel agent"}
        description="N'écrivez aucune donnée personnelle : ce texte est transmis à l'IA."
        save={(f) => saveAgentAction({ ...f, id: agent?.id || null })}
      >
        <Field id="ag-name" label="Nom">
          <Input id="ag-name" name="name" className="h-9" maxLength={100} defaultValue={agent?.name} placeholder="Ex. Contrôleur de gestion" />
        </Field>
        <Field id="ag-desc" label="Description (facultatif)">
          <Input id="ag-desc" name="description" className="h-9" maxLength={500} defaultValue={agent?.description ?? ""} />
        </Field>
        <Field id="ag-ins" label="Consignes">
          <Textarea id="ag-ins" name="instructions" rows={5} maxLength={4000} defaultValue={agent?.instructions} placeholder="Ex. Raisonne toujours en marge, compare à la même période de l'année précédente, réponds en trois phrases." />
        </Field>
        <Field id="ag-ctx" label="Ce que l'agent doit savoir (facultatif)" hint="Des faits : définitions, objectifs, calendrier, limites connues des données.">
          <Textarea id="ag-ctx" name="business_context" rows={4} maxLength={8000} defaultValue={agent?.business_context ?? ""} placeholder="Ex. L'exercice comptable va de juillet à juin. Objectif de marge : 25 %." />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="ag-depth" label="Longueur des réponses">
            <NativeSelect id="ag-depth" name="depth" className="[&_select]:h-9" defaultValue={agent?.depth}>
              {DEPTHS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="ag-focus" label="Ce qui passe en premier">
            <NativeSelect id="ag-focus" name="focus" className="[&_select]:h-9" defaultValue={agent?.focus}>
              {FOCUS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <Field id="ag-checks" label="Vérifications (une par ligne, 10 au maximum)">
          <Textarea id="ag-checks" name="checks" rows={3} defaultValue={agent?.checks.join("\n")} placeholder="Ex. Les montants négatifs sont-ils des retours ?" />
        </Field>
        <Field id="ag-start" label="Questions toutes prêtes (une par ligne, 8 au maximum)">
          <Textarea id="ag-start" name="starters" rows={3} defaultValue={agent?.starters.join("\n")} />
        </Field>
      </FormDialog>

      <FormDialog
        open={entry !== null}
        onClose={() => setEntry(null)}
        title={entry?.id ? "Modifier le contexte" : "Ajouter au contexte"}
        description="N'écrivez aucune donnée personnelle : ce texte est transmis à l'IA."
        save={(f) => saveContextAction({ ...f, id: entry?.id || null, project_id: f.project_id || null, agent_id: f.agent_id || null })}
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="cx-kind" label="Type">
            <NativeSelect id="cx-kind" name="kind" className="[&_select]:h-9" defaultValue={entry?.kind}>
              {KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="cx-project" label="Valable pour">
            <NativeSelect id="cx-project" name="project_id" className="[&_select]:h-9" defaultValue={entry?.project_id ?? ""}>
              <option value="">Tous les projets</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="cx-agent" label="Réservé à l'agent">
            <NativeSelect id="cx-agent" name="agent_id" className="[&_select]:h-9" defaultValue={entry?.agent_id ?? ""}>
              <option value="">Tous les agents</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <Field id="cx-title" label="Titre">
          <Input id="cx-title" name="title" className="h-9" maxLength={200} defaultValue={entry?.title} placeholder="Ex. CA" />
        </Field>
        <Field id="cx-body" label="Contenu" hint={KINDS.map((k) => `${k.label} : ${k.hint}`)[KINDS.findIndex((k) => k.value === (entry?.kind ?? "definition"))]}>
          <Textarea id="cx-body" name="body" rows={6} maxLength={20000} defaultValue={entry?.body} />
        </Field>
        <Field id="cx-file" label="Ou reprendre un fichier texte (.txt, .md)">
          <Input
            id="cx-file"
            type="file"
            accept=".txt,.md,text/plain"
            className="h-9"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              const form = e.target.form
              if (!file || !form) return
              if (file.size > 80_000) return void toast.error("Ce fichier est trop long : 20 000 caractères au maximum.")
              const text = await file.text()
              if (text.length > 20_000) return void toast.error("Ce fichier est trop long : 20 000 caractères au maximum.")
              ;(form.elements.namedItem("body") as HTMLTextAreaElement).value = text
              const title = form.elements.namedItem("title") as HTMLInputElement
              if (!title.value) title.value = file.name.replace(/\.[^.]+$/, "")
            }}
          />
        </Field>
      </FormDialog>

      <Dialog open={use !== null} onOpenChange={(o) => !o && setUse(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Utiliser « {use?.name} »</DialogTitle>
            <DialogDescription>Choisissez le projet : posez une question tout de suite, ou programmez une tâche qui revient.</DialogDescription>
          </DialogHeader>
          {projects.length === 0 && <p className="text-sm text-muted-foreground">Créez d&apos;abord un projet et importez-y des données.</p>}
          <ul className="divide-y">
            {projects.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 py-3">
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
                <Link href={`/projets/${p.id}/assistant?agent=${use?.id}`} className={cn(buttonVariants({ size: "sm" }))}>
                  Poser une question
                </Link>
                <Link href={`/projets/${p.id}/taches`} className={cn(buttonVariants({ size: "sm", variant: "outline" }))}>
                  Tâches
                </Link>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>

      <Dialog open={template !== null} onOpenChange={(o) => !o && setTemplate(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
          {template && (
            <>
              <DialogHeader>
                <DialogTitle>{template.name}</DialogTitle>
                <DialogDescription>{template.description}</DialogDescription>
              </DialogHeader>
              <div className="space-y-4 text-sm">
                <Detail title="Consignes" lines={template.instructions.split("\n")} />
                {template.business_context && <Detail title="Ce que l'agent sait" lines={template.business_context.split("\n")} />}
                <Detail title="Vérifications" lines={template.checks} />
                <Detail title="Questions toutes prêtes" lines={template.starters} />
              </div>
              {!readOnly && (
                <DialogFooter>
                  <Button className="h-9" disabled={pending} onClick={() => copy({ template: template.id })}>
                    Ajouter à mes agents
                  </Button>
                </DialogFooter>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function label(options: readonly { value: string; label: string }[], value: string) {
  return options.find((o) => o.value === value)?.label ?? value
}

function Detail({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div>
      <h4 className="font-medium">{title}</h4>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </div>
  )
}

function FormDialog({
  open,
  onClose,
  title,
  description,
  save,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  description: string
  save: (values: Record<string, FormDataEntryValue>) => Promise<ActionResult>
  children: React.ReactNode
}) {
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) return
        setError(null)
        onClose()
      }}
    >
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            const values = Object.fromEntries([...new FormData(e.currentTarget)].filter(([, v]) => typeof v === "string"))
            setError(null)
            start(async () => {
              const res = await save(values)
              if (!res.ok) return setError(res.error)
              toast.success(res.message)
              onClose()
            })
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <FormAlert message={error} />
          {children}
          <DialogFooter>
            <SubmitButton pending={pending}>Enregistrer</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
