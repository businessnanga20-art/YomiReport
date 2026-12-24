"use client"

import { useState, useTransition } from "react"
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { saveAutomationAction } from "@/app/(app)/projets/[projectId]/taches/actions"
import { Field, FormAlert } from "@/components/forms/field"
import { SubmitButton } from "@/components/forms/submit-button"
import { Button } from "@/components/ui/button"
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { type Automation, type AutomationOptions, type AutomationStep, STEP_TYPES, type StepType, WEEKDAYS, stepLabel } from "./types"

export type Draft = Pick<Automation, "kind" | "name" | "frequency" | "run_day" | "steps"> & { id: string | null }

export function newStep(type: StepType, o: AutomationOptions): AutomationStep {
  const dataset_id = o.datasets[0]?.id ?? ""
  switch (type) {
    case "refresh":
      return { type, dataset_id: o.datasets.find((d) => d.live)?.id ?? "" }
    case "recipe":
      return { type, dataset_id, recipe_id: o.recipes[0]?.id ?? "" }
    case "discoveries":
      return { type, dataset_id }
    case "report":
      return { type, report_id: o.reports[0]?.id ?? "" }
    case "question":
      return { type, dataset_id, question: "", agent_id: null }
    case "notify":
      return { type, to: "equipe", connection_id: null, message: "" }
    case "export":
      return { type, dataset_id, connection_id: o.databases[0]?.id ?? "", table: "yomireport_" }
    default:
      return { type }
  }
}

export function AutomationEditor({ projectId, initial, options, close }: { projectId: string; initial: Draft; options: AutomationOptions; close: () => void }) {
  const [draft, setDraft] = useState(initial)
  const [adding, setAdding] = useState<StepType>("refresh")
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const setSteps = (steps: AutomationStep[]) => setDraft({ ...draft, steps })

  function move(i: number, by: number) {
    const steps = [...draft.steps]
    const [s] = steps.splice(i, 1)
    steps.splice(i + by, 0, s)
    setSteps(steps)
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    start(async () => {
      const res = await saveAutomationAction(projectId, draft)
      if (!res.ok) return setError(res.error)
      toast.success(res.message)
      close()
    })
  }

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>{draft.id ? "Modifier la tâche" : draft.kind === "flux" ? "Nouveau flux de données" : "Nouvelle tâche"}</DialogTitle>
        <DialogDescription>Les étapes s&apos;exécutent dans l&apos;ordre. Si l&apos;une échoue, les suivantes ne sont pas lancées et vous êtes prévenu.</DialogDescription>
      </DialogHeader>
      <FormAlert message={error} />
      <Field id="au-name" label="Nom">
        <Input id="au-name" className="h-9" maxLength={200} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="au-freq" label="Fréquence" hint="Les tâches programmées passent tôt le matin.">
          <NativeSelect
            id="au-freq"
            className="[&_select]:h-9"
            value={draft.frequency}
            onChange={(e) => setDraft({ ...draft, frequency: e.target.value as Draft["frequency"], run_day: ["semaine", "mois"].includes(e.target.value) ? 1 : null })}
          >
            <option value="manuel">Seulement quand je la lance</option>
            <option value="jour">Chaque jour</option>
            <option value="semaine">Chaque semaine</option>
            <option value="mois">Chaque mois</option>
          </NativeSelect>
        </Field>
        {(draft.frequency === "semaine" || draft.frequency === "mois") && (
          <Field id="au-day" label="Jour">
            <NativeSelect id="au-day" className="[&_select]:h-9" value={draft.run_day ?? 1} onChange={(e) => setDraft({ ...draft, run_day: Number(e.target.value) })}>
              {(draft.frequency === "semaine" ? WEEKDAYS : Array.from({ length: 31 }, (_, i) => (i === 30 ? "Dernier jour du mois" : String(i + 1)))).map((d, i) => (
                <option key={d} value={i + 1}>
                  {d}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
      </div>

      <ol className="grid gap-3">
        {draft.steps.map((s, i) => (
          <li key={i} className="grid gap-3 rounded-lg border bg-muted/20 p-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium">
                {i + 1}. {stepLabel(s.type)}
              </span>
              <div className="ml-auto flex">
                <Button type="button" variant="ghost" size="icon-sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Monter l'étape">
                  <ArrowUpIcon />
                </Button>
                <Button type="button" variant="ghost" size="icon-sm" disabled={i === draft.steps.length - 1} onClick={() => move(i, 1)} aria-label="Descendre l'étape">
                  <ArrowDownIcon />
                </Button>
                <Button type="button" variant="ghost" size="icon-sm" onClick={() => setSteps(draft.steps.filter((_, j) => j !== i))} aria-label="Retirer l'étape">
                  <Trash2Icon />
                </Button>
              </div>
            </div>
            <StepFields id={`st-${i}`} step={s} options={options} onChange={(next) => setSteps(draft.steps.map((x, j) => (j === i ? next : x)))} />
          </li>
        ))}
      </ol>
      <div className="flex gap-2">
        <NativeSelect aria-label="Étape à ajouter" className="[&_select]:h-9" value={adding} onChange={(e) => setAdding(e.target.value as StepType)}>
          {STEP_TYPES.map((t) => (
            <option key={t.type} value={t.type}>
              {t.label}
            </option>
          ))}
        </NativeSelect>
        <Button type="button" variant="outline" className="h-9" disabled={draft.steps.length >= 12} onClick={() => setSteps([...draft.steps, newStep(adding, options)])}>
          <PlusIcon data-icon="inline-start" />
          Ajouter
        </Button>
      </div>
      <DialogFooter>
        <SubmitButton pending={pending}>Enregistrer</SubmitButton>
      </DialogFooter>
    </form>
  )
}

function Pick({ id, label, empty, options, value, onChange }: { id: string; label: string; empty: string; options: { id: string; name: string }[]; value: string; onChange: (v: string) => void }) {
  return (
    <Field id={id} label={label} error={options.length ? undefined : empty}>
      <NativeSelect id={id} className="[&_select]:h-9" value={value} onChange={(e) => onChange(e.target.value)} disabled={!options.length}>
        {!options.some((o) => o.id === value) && <option value={value}>Choisir…</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </NativeSelect>
    </Field>
  )
}

function StepFields({ id, step, options, onChange }: { id: string; step: AutomationStep; options: AutomationOptions; onChange: (s: AutomationStep) => void }) {
  const dataset = "dataset_id" in step && (
    <Pick
      id={`${id}-d`}
      label="Jeu de données"
      empty={step.type === "refresh" ? "Aucune source connectée dans ce projet : un fichier importé ne peut pas être relu." : "Aucun jeu de données dans ce projet."}
      options={step.type === "refresh" ? options.datasets.filter((d) => d.live) : options.datasets}
      value={step.dataset_id}
      onChange={(v) => onChange({ ...step, dataset_id: v })}
    />
  )
  switch (step.type) {
    case "refresh":
    case "discoveries":
      return dataset
    case "recipe":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          {dataset}
          <Pick id={`${id}-r`} label="Recette" empty="Enregistrez d'abord une recette dans l'onglet Corrections." options={options.recipes} value={step.recipe_id} onChange={(v) => onChange({ ...step, recipe_id: v })} />
        </div>
      )
    case "report":
      return <Pick id={`${id}-p`} label="Rapport" empty="Créez d'abord un rapport dans l'onglet Rapports." options={options.reports} value={step.report_id} onChange={(v) => onChange({ ...step, report_id: v })} />
    case "question":
      return (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {dataset}
            <Field id={`${id}-a`} label="Agent">
              <NativeSelect id={`${id}-a`} className="[&_select]:h-9" value={step.agent_id ?? ""} onChange={(e) => onChange({ ...step, agent_id: e.target.value || null })}>
                <option value="">Assistant général</option>
                {options.agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <Field id={`${id}-q`} label="Question" hint="Chaque passage consomme une question de votre quota mensuel.">
            <Textarea id={`${id}-q`} rows={2} maxLength={2000} value={step.question} onChange={(e) => onChange({ ...step, question: e.target.value })} />
          </Field>
        </>
      )
    case "notify":
      return (
        <>
          <Field id={`${id}-t`} label="Destinataire">
            <NativeSelect
              id={`${id}-t`}
              className="[&_select]:h-9"
              value={step.connection_id ?? step.to}
              onChange={(e) => {
                const v = e.target.value
                onChange(v === "equipe" || v === "moi" ? { ...step, to: v, connection_id: null } : { ...step, connection_id: v })
              }}
            >
              <option value="equipe">Toute l&apos;équipe du projet, dans YomiReport</option>
              <option value="moi">Moi seulement, dans YomiReport</option>
              {options.slack.map((c) => (
                <option key={c.id} value={c.id}>
                  Slack : {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id={`${id}-m`} label="Message (facultatif)" hint="Les résultats des étapes précédentes sont ajoutés automatiquement.">
            <Input id={`${id}-m`} className="h-9" maxLength={1000} value={step.message} onChange={(e) => onChange({ ...step, message: e.target.value })} />
          </Field>
        </>
      )
    case "export":
      return (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {dataset}
            <Pick id={`${id}-c`} label="Base de destination" empty="Ajoutez une connexion PostgreSQL ou MySQL dans Sources." options={options.databases} value={step.connection_id} onChange={(v) => onChange({ ...step, connection_id: v })} />
          </div>
          <Field id={`${id}-n`} label="Table à remplir" hint="Cette table est entièrement remplacée à chaque passage. Le préfixe « yomireport_ » protège vos autres tables.">
            <Input id={`${id}-n`} className="h-9 font-mono" maxLength={51} value={step.table} onChange={(e) => onChange({ ...step, table: e.target.value })} />
          </Field>
        </>
      )
    default:
      return <p className="text-sm text-muted-foreground">{step.type === "alerts" ? "Toutes les alertes actives du projet." : "Tous les indicateurs chiffrés du projet."}</p>
  }
}
