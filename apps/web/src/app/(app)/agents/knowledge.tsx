"use client"

import { useState, useTransition } from "react"
import { BookMarkedIcon, BotIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { Field, FormAlert } from "@/components/forms/field"
import { SubmitButton } from "@/components/forms/submit-button"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import type { ActionResult } from "@/lib/action-result"
import { deleteKnowledgeAction, saveAgentAction, saveContextAction } from "./actions"

export type AgentRow = { id: string; name: string; description: string | null; instructions: string; checks: string[]; starters: string[] }
export type ContextRow = { id: string; project_id: string | null; kind: string; title: string; body: string }
type Project = { id: string; name: string }

const KINDS = [
  { value: "definition", label: "Définition", hint: "Ce que veut dire un mot ou un sigle dans votre organisation." },
  { value: "regle", label: "Règle de calcul", hint: "Ex. « Le chiffre d'affaires s'entend hors taxes, annulations exclues »." },
  { value: "document", label: "Document", hint: "Collez l'extrait utile d'une note ou d'une procédure." },
]
const NEW_AGENT: AgentRow = { id: "", name: "", description: "", instructions: "", checks: [], starters: [] }
const NEW_CONTEXT: ContextRow = { id: "", project_id: null, kind: "definition", title: "", body: "" }

export function Knowledge({ agents, entries, projects, readOnly }: { agents: AgentRow[]; entries: ContextRow[]; projects: Project[]; readOnly: boolean }) {
  const [agent, setAgent] = useState<AgentRow | null>(null)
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
  const buttons = (edit: () => void, del: () => void, name: string) =>
    !readOnly && (
      <div className="flex shrink-0">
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
            Agents
          </h2>
          {agents.length > 0 && addAgent}
        </div>
        {agents.length === 0 ? (
          <EmptyState icon={BotIcon} title="Aucun agent" description="Créez un assistant spécialisé : ses consignes, ses vérifications et ses questions toutes prêtes." action={addAgent} />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {agents.map((a) => (
              <li key={a.id} className="flex items-start gap-3 rounded-xl border bg-card p-5 shadow-soft">
                <div className="min-w-0 flex-1">
                  <h3 className="truncate font-semibold">{a.name}</h3>
                  <p className="mt-1 line-clamp-3 text-sm text-muted-foreground">{a.description || a.instructions}</p>
                </div>
                {buttons(() => setAgent(a), () => remove("agents", a.id, a.name), a.name)}
              </li>
            ))}
          </ul>
        )}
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
        save={(f) => saveContextAction({ ...f, id: entry?.id || null, project_id: f.project_id || null })}
      >
        <div className="grid gap-4 sm:grid-cols-2">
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
        </div>
        <Field id="cx-title" label="Titre">
          <Input id="cx-title" name="title" className="h-9" maxLength={200} defaultValue={entry?.title} placeholder="Ex. CA" />
        </Field>
        <Field id="cx-body" label="Contenu" hint={KINDS.map((k) => `${k.label} : ${k.hint}`)[KINDS.findIndex((k) => k.value === (entry?.kind ?? "definition"))]}>
          <Textarea id="cx-body" name="body" rows={6} maxLength={20000} defaultValue={entry?.body} />
        </Field>
      </FormDialog>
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
            const values = Object.fromEntries(new FormData(e.currentTarget))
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
