"use client"

import Link from "next/link"
import { useEffect, useMemo, useRef, useState, useTransition } from "react"
import {
  CheckIcon,
  EyeIcon,
  EyeOffIcon,
  Loader2Icon,
  PlayIcon,
  RotateCcwIcon,
  SearchIcon,
  Settings2Icon,
  ShieldCheckIcon,
  SparklesIcon,
  TableIcon,
} from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { formatNumber } from "@/lib/format"
import {
  type AnomalyStatus,
  OPERATION_FAMILY_LABELS,
  type OperationInfo,
  PLAN_PHASES,
  type PreviewResult,
  SEVERITY_BADGE,
  SEVERITY_LABELS,
  STATUS_LABELS,
  type Severity,
  type Step,
  type SuggestedStep,
  cleanStep,
  phaseOf,
} from "@/lib/quality"
import { cn } from "@/lib/utils"
import { applyStepsAction, previewStepAction, setAnomalyStatusAction } from "../quality-actions"
import { useWorkspaceJobs } from "../workspace-jobs"
import { DateOrderChooser, GroupChooser, readGroups } from "./human-choice"
import { StepParamsForm, paramLabel } from "./step-params-form"
import { StepPreview } from "./step-preview"

export type PlanAnomaly = {
  id: string
  code: string
  family: string
  title: string
  severity: Severity
  column_names: string[]
  affected_rows: number
  explanation: string | null
  suggested_steps: SuggestedStep[]
  safe: boolean
  status: AnomalyStatus
  details: Record<string, unknown>
}

type Ctx = {
  datasetId: string
  versionId: string
  projectId: string
  columns: string[]
  ops: Map<string, OperationInfo>
}

const SEVERITY_RANK: Record<Severity, number> = { bloquante: 0, importante: 1, mineure: 2 }

function stepSummary(step: Step): string {
  const p = step.params
  const parts: string[] = []
  for (const key of ["column", "columns", "id_column", "start", "end", "target"]) {
    const v = p[key]
    if (typeof v === "string") parts.push(`${paramLabel(key)} : ${v}`)
    else if (Array.isArray(v) && v.length && typeof v[0] === "string") parts.push(`${paramLabel(key)} : ${(v as string[]).slice(0, 4).join(", ")}${v.length > 4 ? "…" : ""}`)
  }
  if (Array.isArray(p.rows)) parts.push(`${formatNumber(p.rows.length)} ligne(s) ciblée(s)`)
  if (p.mapping && typeof p.mapping === "object") parts.push(`${Object.keys(p.mapping).length} remplacement(s)`)
  if (Array.isArray(p.groups)) parts.push(`${p.groups.length} groupe(s)`)
  return parts.join(" · ")
}

export function useApply(ctx: Pick<Ctx, "datasetId" | "versionId">) {
  const { track, busy } = useWorkspaceJobs()
  const [pending, startTransition] = useTransition()
  const apply = (steps: Step[], anomalyIds: string[], note?: string, after?: () => void) =>
    startTransition(async () => {
      const res = await applyStepsAction(ctx.datasetId, { versionId: ctx.versionId, steps, anomalyIds, note })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      if (res.data) track(res.data.jobId)
      toast.success("Correction lancée : une nouvelle version va être créée.")
      after?.()
    })
  return { apply, pending, busy }
}

// ---------------------------------------------------------------------------

export function CorrectionPlan({
  anomalies,
  operations,
  operationsError,
  columns,
  datasetId,
  versionId,
  projectId,
  focusId,
}: {
  anomalies: PlanAnomaly[]
  operations: OperationInfo[]
  operationsError: string | null
  columns: string[]
  datasetId: string
  versionId: string
  projectId: string
  focusId: string | null
}) {
  const ops = useMemo(() => new Map(operations.map((o) => [o.op, o])), [operations])
  const ctx: Ctx = { datasetId, versionId, projectId, columns, ops }
  const [overrides, setOverrides] = useState<Record<string, AnomalyStatus>>({})
  const list = anomalies.map((a) => (overrides[a.id] ? { ...a, status: overrides[a.id] } : a))
  const open = list
    .filter((a) => a.status === "ouverte" && a.suggested_steps.length > 0)
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.affected_rows - a.affected_rows)
  const closed = list.filter((a) => a.status !== "ouverte")
  const noFix = list.filter((a) => a.status === "ouverte" && a.suggested_steps.length === 0)
  const safeItems = open.filter((a) => a.safe && a.suggested_steps.every((s) => ops.get(s.op)?.safe))

  return (
    <div className="space-y-6">
      {operationsError && (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {operationsError}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-soft">
        <div className="text-sm">
          <p className="font-medium">
            {open.length} étape{open.length > 1 ? "s" : ""} proposée{open.length > 1 ? "s" : ""}, dans l&apos;ordre recommandé
          </p>
          <p className="text-muted-foreground">
            Vous validez chaque étape : aperçu avant / après, application, ou ignorer. Chaque application crée une nouvelle version et
            relance l&apos;audit.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <AddStepDialog ctx={ctx} operations={operations} />
          <SafeStepsButton ctx={ctx} items={safeItems} />
        </div>
      </div>

      <ol className="relative space-y-6">
        {PLAN_PHASES.map((phase) => {
          const items = open.filter((a) => phaseOf(a.family) === phase.key)
          return (
            <li key={phase.key} className="relative pl-11">
              <span
                className={cn(
                  "absolute top-0 left-0 flex size-8 items-center justify-center rounded-full border text-sm font-semibold tabular-nums",
                  items.length ? "border-primary/40 bg-primary/10 text-primary" : "border-success/40 bg-success/10 text-success"
                )}
                aria-hidden
              >
                {items.length ? phase.key : <CheckIcon className="size-4" />}
              </span>
              <div className="flex min-h-8 flex-wrap items-baseline gap-x-3">
                <h3 className="text-base font-semibold tracking-tight">{phase.label}</h3>
                <span className="text-sm text-muted-foreground">{items.length ? phase.hint : "Rien à corriger à cette étape"}</span>
              </div>
              {items.length > 0 && (
                <div className="mt-3 space-y-3">
                  {items.map((a) => (
                    <PlanItem
                      key={a.id}
                      anomaly={a}
                      ctx={ctx}
                      focused={a.id === focusId}
                      onStatus={(s) => setOverrides((o) => ({ ...o, [a.id]: s }))}
                    />
                  ))}
                </div>
              )}
            </li>
          )
        })}
      </ol>

      {noFix.length > 0 && (
        <section className="rounded-xl border bg-card p-4 shadow-soft">
          <h3 className="text-sm font-semibold">À vérifier manuellement ({noFix.length})</h3>
          <p className="text-sm text-muted-foreground">Ces anomalies n&apos;ont pas de correction automatique : examinez les lignes concernées.</p>
          <ul className="mt-2 divide-y">
            {noFix.map((a) => (
              <ClosedRow key={a.id} anomaly={a} ctx={ctx} onStatus={(s) => setOverrides((o) => ({ ...o, [a.id]: s }))} />
            ))}
          </ul>
        </section>
      )}

      {closed.length > 0 && (
        <details className="group rounded-xl border bg-card p-4 shadow-soft">
          <summary className="cursor-pointer text-sm font-semibold">
            Anomalies corrigées ou ignorées ({closed.length})
          </summary>
          <ul className="mt-2 divide-y">
            {closed.map((a) => (
              <ClosedRow key={a.id} anomaly={a} ctx={ctx} onStatus={(s) => setOverrides((o) => ({ ...o, [a.id]: s }))} />
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

function ClosedRow({ anomaly: a, ctx, onStatus }: { anomaly: PlanAnomaly; ctx: Ctx; onStatus: (s: AnomalyStatus) => void }) {
  const [pending, startTransition] = useTransition()
  const toggle = (next: "ouverte" | "ignoree") =>
    startTransition(async () => {
      const res = await setAnomalyStatusAction(a.id, next)
      if (!res.ok) toast.error(res.error)
      else onStatus(next)
    })
  return (
    <li className="flex flex-wrap items-center gap-3 py-2 text-sm">
      <span className="font-mono text-xs text-muted-foreground">{a.code}</span>
      <span className="min-w-0 flex-1 truncate">
        {a.title}
        {a.column_names.length > 0 && <span className="text-muted-foreground"> — {a.column_names.join(", ")}</span>}
      </span>
      {a.status !== "ouverte" && <Badge variant={a.status === "corrigee" ? "success" : "outline"}>{STATUS_LABELS[a.status]}</Badge>}
      <Link href={`/projets/${ctx.projectId}/donnees/${ctx.datasetId}?anomalie=${a.id}`} className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}>
        <TableIcon data-icon="inline-start" />
        Voir les lignes
      </Link>
      {a.status === "ouverte" ? (
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => toggle("ignoree")}>
          <EyeOffIcon data-icon="inline-start" />
          Ignorer
        </Button>
      ) : (
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => toggle("ouverte")}>
          <RotateCcwIcon data-icon="inline-start" />
          Rouvrir
        </Button>
      )}
    </li>
  )
}

// ---------------------------------------------------------------------------

function PlanItem({ anomaly: a, ctx, focused, onStatus }: { anomaly: PlanAnomaly; ctx: Ctx; focused: boolean; onStatus: (s: AnomalyStatus) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pending, startTransition] = useTransition()
  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" })
  }, [focused])

  const alternatives = Array.isArray(a.details.alternatives)
    ? (a.details.alternatives as { step?: Step; label?: string }[]).filter((x) => x.step?.op && x.label)
    : []

  const ignore = () =>
    startTransition(async () => {
      const res = await setAnomalyStatusAction(a.id, "ignoree")
      if (!res.ok) toast.error(res.error)
      else {
        onStatus("ignoree")
        toast.success("Anomalie ignorée : elle reste consultable plus bas.")
      }
    })

  return (
    <div
      ref={ref}
      id={`anomalie-${a.id}`}
      className={cn("rounded-xl border bg-card shadow-soft transition-shadow", focused && "ring-2 ring-primary/50")}
    >
      <div className="flex flex-wrap items-start gap-3 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{a.code}</span>
            <Badge variant={SEVERITY_BADGE[a.severity]}>{SEVERITY_LABELS[a.severity]}</Badge>
            {a.safe && (
              <Badge variant="success">
                <SparklesIcon />
                Sûre
              </Badge>
            )}
          </div>
          <p className="mt-1 font-medium">{a.title}</p>
          <p className="text-xs text-muted-foreground">
            {a.column_names.length ? a.column_names.join(", ") : "Tout le tableau"} · {formatNumber(a.affected_rows)} ligne
            {a.affected_rows > 1 ? "s" : ""} touchée{a.affected_rows > 1 ? "s" : ""}
          </p>
        </div>
        <div className="flex gap-1">
          <Link
            href={`/projets/${ctx.projectId}/donnees/${ctx.datasetId}?anomalie=${a.id}`}
            className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}
          >
            <TableIcon data-icon="inline-start" />
            Lignes
          </Link>
          <Button variant="ghost" size="sm" onClick={ignore} disabled={pending}>
            {pending ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <EyeOffIcon data-icon="inline-start" />}
            Ignorer
          </Button>
        </div>
      </div>
      <ul className="divide-y">
        {a.suggested_steps.map((s, i) => (
          <StepRow key={i} anomaly={a} initial={s} ctx={ctx} alternatives={i === 0 ? alternatives : []} />
        ))}
      </ul>
    </div>
  )
}

// ---------------------------------------------------------------------------

function StepRow({
  anomaly,
  initial,
  ctx,
  alternatives,
}: {
  anomaly: PlanAnomaly
  initial: SuggestedStep
  ctx: Ctx
  alternatives: { step?: Step; label?: string }[]
}) {
  const [step, setStep] = useState<Step>(() => cleanStep(initial))
  const [edited, setEdited] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const { apply, pending, busy } = useApply(ctx)
  const op = ctx.ops.get(step.op)

  const groups = (anomaly.code === "INC-01" && step.op === "map_values") || (anomaly.code === "DOU-03" && step.op === "merge_fuzzy_duplicates")
    ? readGroups(anomaly.code, anomaly.details)
    : []
  const ambiguousDates = anomaly.code === "TYP-03" && step.op === "to_date" && Number(anomaly.details.ambiguous_count ?? 0) > 0
  const [groupStep, setGroupStep] = useState<Step | null | undefined>(undefined)
  const effective = groups.length && groupStep !== undefined ? groupStep : step

  const update = (next: Step) => {
    setStep(next)
    setEdited(true)
  }

  return (
    <li className="space-y-3 px-4 py-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">
            {op?.label ?? "Correction"}
            {edited && <span className="ml-2 text-xs font-normal text-primary">paramètres modifiés</span>}
          </p>
          <p className="text-sm text-muted-foreground">
            {!effective ? "Aucun groupe retenu : cochez au moins une écriture à regrouper." : !edited && initial.effect ? initial.effect : stepSummary(effective)}
          </p>
          {effective && !edited && initial.effect && stepSummary(effective) && <p className="text-xs text-muted-foreground/80">{stepSummary(effective)}</p>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button variant="outline" size="sm" onClick={() => setPreviewOpen(true)} disabled={!effective}>
            <EyeIcon data-icon="inline-start" />
            Aperçu
          </Button>
          {op && !groups.length && (
            <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
              <Settings2Icon data-icon="inline-start" />
              Modifier les paramètres
            </Button>
          )}
          <Button size="sm" disabled={pending || busy || !effective} onClick={() => effective && apply([effective], [anomaly.id])}>
            {pending ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
            Appliquer
          </Button>
        </div>
      </div>

      {alternatives.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">Autres options :</span>
          {alternatives.map((alt) => (
            <button
              key={alt.label}
              type="button"
              onClick={() => update(cleanStep(alt.step as Step))}
              className={cn(
                "rounded-md border px-2 py-1 transition-colors hover:bg-muted",
                alt.step?.op === step.op && "border-primary bg-primary/10 text-primary"
              )}
            >
              {alt.label}
            </button>
          ))}
          <span className="text-muted-foreground">ou « Ignorer » pour garder la colonne en connaissance de cause.</span>
        </div>
      )}

      {groups.length > 0 && <GroupChooser code={anomaly.code} column={String(step.params.column ?? "")} groups={groups} onChange={setGroupStep} />}
      {ambiguousDates && <DateOrderChooser step={step} details={anomaly.details} onChange={update} />}

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[90vh] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{op?.label ?? "Paramètres"}</DialogTitle>
            <DialogDescription>Ajustez les paramètres, puis vérifiez le résultat avec l&apos;aperçu.</DialogDescription>
          </DialogHeader>
          {op && <ParamsEditor operation={op} initial={step} columns={ctx.columns} onSave={(s) => {
                update(s)
                setEditOpen(false)
              }} onCancel={() => setEditOpen(false)} />}
        </DialogContent>
      </Dialog>

      {effective && (
        <PreviewDialog
          open={previewOpen}
          onOpenChange={setPreviewOpen}
          ctx={ctx}
          step={effective}
          title={op?.label ?? "Aperçu"}
          applying={pending}
          disabled={busy}
          onApply={() => apply([effective], [anomaly.id], undefined, () => setPreviewOpen(false))}
        />
      )}
    </li>
  )
}

function ParamsEditor({
  operation,
  initial,
  columns,
  onSave,
  onCancel,
}: {
  operation: OperationInfo
  initial: Step
  columns: string[]
  onSave: (step: Step) => void
  onCancel: () => void
}) {
  const [params, setParams] = useState<Record<string, unknown>>(initial.params)
  const [jsonError, setJsonError] = useState<Record<string, string | null>>({})
  const invalid = Object.values(jsonError).some(Boolean)
  return (
    <>
      <div className="min-h-0 overflow-y-auto pr-1">
        <StepParamsForm
          operation={operation}
          params={params}
          columns={columns}
          onChange={setParams}
          onJsonError={(f, e) => setJsonError((j) => ({ ...j, [f]: e }))}
        />
      </div>
      <DialogFooter>
        <Button variant="outline" className="h-9" onClick={onCancel}>
          Annuler
        </Button>
        <Button className="h-9" disabled={invalid} onClick={() => onSave({ op: operation.op, params })}>
          Enregistrer les paramètres
        </Button>
      </DialogFooter>
    </>
  )
}

export function PreviewDialog({
  open,
  onOpenChange,
  ctx,
  step,
  title,
  applying,
  disabled,
  onApply,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  ctx: Pick<Ctx, "datasetId">
  step: Step
  title: string
  applying: boolean
  disabled: boolean
  onApply: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Aperçu — {title}</DialogTitle>
          <DialogDescription>Résultat calculé sur la version actuelle, sans rien modifier.</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto pr-1">{open && <PreviewLoader ctx={ctx} step={step} />}</div>
        <DialogFooter>
          <Button variant="outline" className="h-9" onClick={() => onOpenChange(false)}>
            Fermer
          </Button>
          <Button className="h-9" onClick={onApply} disabled={applying || disabled}>
            {applying ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
            Appliquer cette étape
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Charge l'aperçu à l'ouverture (et à chaque changement d'étape). */
function PreviewLoader({ ctx, step }: { ctx: Pick<Ctx, "datasetId">; step: Step }) {
  const key = JSON.stringify(step)
  const [state, setState] = useState<{ key: string; data?: PreviewResult; error?: string } | null>(null)
  useEffect(() => {
    let cancelled = false
    previewStepAction(ctx.datasetId, JSON.parse(key)).then((res) => {
      if (cancelled) return
      setState(res.ok ? { key, data: res.data } : { key, error: res.error })
    })
    return () => {
      cancelled = true
    }
  }, [ctx.datasetId, key])

  if (!state || state.key !== key) {
    return (
      <div className="space-y-3" aria-busy="true">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" />
          Calcul de l&apos;aperçu…
        </div>
        <div className="h-8 w-1/2 animate-pulse rounded-lg bg-muted" />
        <div className="h-56 animate-pulse rounded-lg bg-muted" />
      </div>
    )
  }
  if (state.error) {
    return (
      <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
        {state.error}
      </p>
    )
  }
  return state.data ? <StepPreview preview={state.data} /> : null
}

// ---------------------------------------------------------------------------

function SafeStepsButton({ ctx, items }: { ctx: Ctx; items: PlanAnomaly[] }) {
  const [open, setOpen] = useState(false)
  const { apply, pending, busy } = useApply(ctx)
  const steps = items.flatMap((a) => a.suggested_steps.map((s) => cleanStep(s)))
  return (
    <>
      <Button className="h-9" disabled={!items.length || busy} onClick={() => setOpen(true)}>
        <ShieldCheckIcon data-icon="inline-start" />
        Appliquer les corrections sûres{items.length ? ` (${items.length})` : ""}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Appliquer les corrections sûres</DialogTitle>
            <DialogDescription>
              Ces corrections ne changent pas le sens des données (espaces, casse, encodage, faux vides, dates non ambiguës). Elles
              seront appliquées ensemble, dans une seule nouvelle version.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-72 space-y-1.5 overflow-y-auto text-sm">
            {items.map((a) => (
              <li key={a.id} className="flex items-start gap-2">
                <CheckIcon className="mt-0.5 size-4 shrink-0 text-success" />
                <span>
                  <span className="font-mono text-xs text-muted-foreground">{a.code}</span> {a.title}
                  {a.column_names.length > 0 && <span className="text-muted-foreground"> — {a.column_names.join(", ")}</span>}
                </span>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="outline" className="h-9" onClick={() => setOpen(false)}>
              Annuler
            </Button>
            <Button
              className="h-9"
              disabled={pending || busy}
              onClick={() =>
                apply(
                  steps,
                  items.map((a) => a.id),
                  `Corrections sûres (${steps.length} étape${steps.length > 1 ? "s" : ""})`,
                  () => setOpen(false)
                )
              }
            >
              {pending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              Appliquer {steps.length} étape{steps.length > 1 ? "s" : ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** Catalogue des opérations : ajout d'une étape manuelle (section 6.2). */
function AddStepDialog({ ctx, operations }: { ctx: Ctx; operations: OperationInfo[] }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [chosen, setChosen] = useState<OperationInfo | null>(null)
  const [params, setParams] = useState<Record<string, unknown>>({})
  const [jsonError, setJsonError] = useState<Record<string, string | null>>({})
  const [showPreview, setShowPreview] = useState(false)
  const { apply, pending, busy } = useApply(ctx)
  const q = query.trim().toLowerCase()
  const filtered = operations.filter((o) => !q || o.label.toLowerCase().includes(q))
  const families = Array.from(new Set(filtered.map((o) => o.family)))
  const step: Step | null = chosen ? { op: chosen.op, params } : null

  const reset = () => {
    setChosen(null)
    setParams({})
    setShowPreview(false)
    setJsonError({})
  }

  return (
    <>
      <Button
        variant="outline"
        className="h-9"
        disabled={!operations.length}
        onClick={() => {
          reset()
          setQuery("")
          setOpen(true)
        }}
      >
        <SparklesIcon data-icon="inline-start" />
        Ajouter une étape
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{chosen ? chosen.label : "Ajouter une étape de correction"}</DialogTitle>
            <DialogDescription>
              {chosen ? "Renseignez les paramètres, vérifiez l'aperçu puis appliquez." : "Choisissez une opération du catalogue."}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 overflow-y-auto pr-1">
            {!chosen ? (
              <div className="space-y-4">
                <div className="relative">
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input className="pl-8" placeholder="Rechercher une opération…" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
                </div>
                {families.map((f) => (
                  <div key={f}>
                    <p className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{OPERATION_FAMILY_LABELS[f] ?? f}</p>
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      {filtered
                        .filter((o) => o.family === f)
                        .map((o) => (
                          <button
                            key={o.op}
                            type="button"
                            onClick={() => {
                              setChosen(o)
                              setParams({})
                            }}
                            className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:border-primary/40 hover:bg-primary/5"
                          >
                            {o.label}
                            {o.safe && <Badge variant="success">Sûre</Badge>}
                          </button>
                        ))}
                    </div>
                  </div>
                ))}
                {filtered.length === 0 && <p className="text-sm text-muted-foreground">Aucune opération ne correspond à cette recherche.</p>}
              </div>
            ) : (
              <div className="space-y-5">
                <StepParamsForm
                  operation={chosen}
                  params={params}
                  columns={ctx.columns}
                  onChange={(p) => {
                    setParams(p)
                    setShowPreview(false)
                  }}
                  onJsonError={(f, e) => setJsonError((j) => ({ ...j, [f]: e }))}
                />
                {showPreview && step && (
                  <div className="border-t pt-4">
                    <PreviewLoader ctx={ctx} step={step} />
                  </div>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            {chosen ? (
              <>
                <Button variant="ghost" className="h-9 sm:mr-auto" onClick={reset}>
                  Changer d&apos;opération
                </Button>
                <Button variant="outline" className="h-9" onClick={() => setShowPreview(true)} disabled={Object.values(jsonError).some(Boolean)}>
                  <EyeIcon data-icon="inline-start" />
                  Aperçu
                </Button>
                <Button
                  className="h-9"
                  disabled={pending || busy || Object.values(jsonError).some(Boolean)}
                  onClick={() => step && apply([step], [], undefined, () => setOpen(false))}
                >
                  {pending ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
                  Appliquer
                </Button>
              </>
            ) : (
              <Button variant="outline" className="h-9" onClick={() => setOpen(false)}>
                Fermer
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
