"use client"

import Link from "next/link"
import { useMemo, useState, useTransition } from "react"
import {
  ArrowRightIcon,
  CheckCircle2Icon,
  EyeIcon,
  EyeOffIcon,
  FilterXIcon,
  Loader2Icon,
  RotateCcwIcon,
  SparklesIcon,
  TableIcon,
  WandSparklesIcon,
} from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { NativeSelect } from "@/components/ui/native-select"
import { formatNumber, formatPercent } from "@/lib/format"
import {
  type AnomalyStatus,
  FAMILY_ORDER,
  SEVERITIES,
  SEVERITY_BADGE,
  SEVERITY_HINTS,
  SEVERITY_LABELS,
  STATUS_LABELS,
  type Severity,
  type SuggestedStep,
  cellText,
  familyLabel,
} from "@/lib/quality"
import { cn } from "@/lib/utils"
import { setAnomalyStatusAction } from "../quality-actions"

export type AnomalyItem = {
  id: string
  code: string
  family: string
  title: string
  severity: Severity
  column_names: string[]
  affected_rows: number
  affected_pct: number | null
  row_count: number
  examples: { row?: number; values?: Record<string, unknown>; suggestion?: unknown }[]
  explanation: string | null
  suggested_steps: SuggestedStep[]
  safe: boolean
  status: AnomalyStatus
}

const SEVERITY_RANK: Record<Severity, number> = { bloquante: 0, importante: 1, mineure: 2 }

export function AnomalyBrowser({
  anomalies: initial,
  projectId,
  datasetId,
}: {
  anomalies: AnomalyItem[]
  projectId: string
  datasetId: string
}) {
  const [overrides, setOverrides] = useState<Record<string, AnomalyStatus>>({})
  const anomalies = useMemo(
    () => initial.map((a) => (overrides[a.id] ? { ...a, status: overrides[a.id] } : a)),
    [initial, overrides]
  )
  const [family, setFamily] = useState("")
  const [severity, setSeverity] = useState("")
  const [column, setColumn] = useState("")
  const [status, setStatus] = useState<"" | AnomalyStatus>("ouverte")
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const families = FAMILY_ORDER.filter((f) => anomalies.some((a) => a.family === f))
  const columns = Array.from(new Set(anomalies.flatMap((a) => a.column_names))).sort((a, b) => a.localeCompare(b, "fr"))
  const filtered = anomalies
    .filter(
      (a) =>
        (!family || a.family === family) &&
        (!severity || a.severity === severity) &&
        (!column || a.column_names.includes(column)) &&
        (!status || a.status === status)
    )
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.affected_rows - a.affected_rows)
  const grouped = FAMILY_ORDER.map((f) => ({ family: f, items: filtered.filter((a) => a.family === f) })).filter((g) => g.items.length)
  const selected = filtered.find((a) => a.id === selectedId) ?? grouped[0]?.items[0] ?? null
  const hasFilter = family || severity || column || status !== "ouverte"
  const statusCounts = {
    ouverte: anomalies.filter((a) => a.status === "ouverte").length,
    corrigee: anomalies.filter((a) => a.status === "corrigee").length,
    ignoree: anomalies.filter((a) => a.status === "ignoree").length,
  }

  return (
    <section aria-labelledby="anomalies-title" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 id="anomalies-title" className="text-base font-semibold tracking-tight">
            Anomalies détectées
          </h3>
          <p className="text-sm text-muted-foreground">
            {statusCounts.ouverte} à traiter · {statusCounts.corrigee} corrigée{statusCounts.corrigee > 1 ? "s" : ""} ·{" "}
            {statusCounts.ignoree} ignorée{statusCounts.ignoree > 1 ? "s" : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect aria-label="Famille" className="w-48 [&_select]:h-9" value={family} onChange={(e) => setFamily(e.target.value)}>
            <option value="">Toutes les familles</option>
            {families.map((f) => (
              <option key={f} value={f}>
                {familyLabel(f)}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect aria-label="Gravité" className="w-40 [&_select]:h-9" value={severity} onChange={(e) => setSeverity(e.target.value)}>
            <option value="">Toutes gravités</option>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {SEVERITY_LABELS[s]}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect aria-label="Colonne" className="w-48 [&_select]:h-9" value={column} onChange={(e) => setColumn(e.target.value)}>
            <option value="">Toutes les colonnes</option>
            {columns.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect
            aria-label="Statut"
            className="w-36 [&_select]:h-9"
            value={status}
            onChange={(e) => setStatus(e.target.value as "" | AnomalyStatus)}
          >
            <option value="">Tous statuts</option>
            {(Object.keys(STATUS_LABELS) as AnomalyStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </NativeSelect>
          {hasFilter && (
            <Button
              variant="ghost"
              className="h-9"
              onClick={() => {
                setFamily("")
                setSeverity("")
                setColumn("")
                setStatus("ouverte")
              }}
            >
              <FilterXIcon data-icon="inline-start" />
              Réinitialiser
            </Button>
          )}
        </div>
      </div>

      {anomalies.length === 0 ? (
        <EmptyState
          icon={CheckCircle2Icon}
          title="Aucune anomalie détectée"
          description="Tous les contrôles du catalogue sont passés : ce jeu de données est prêt pour l'analyse."
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={statusCounts.ouverte === 0 && status === "ouverte" ? CheckCircle2Icon : FilterXIcon}
          title={statusCounts.ouverte === 0 && status === "ouverte" ? "Toutes les anomalies ont été traitées" : "Aucune anomalie pour ces filtres"}
          description={
            statusCounts.ouverte === 0 && status === "ouverte"
              ? "Chaque anomalie a été corrigée ou volontairement ignorée. Affichez « Tous statuts » pour les revoir."
              : "Modifiez ou réinitialisez les filtres pour afficher d'autres anomalies."
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
          <div className="space-y-4">
            {grouped.map((g) => (
              <div key={g.family} className="overflow-hidden rounded-xl border bg-card shadow-soft">
                <div className="flex items-center justify-between border-b bg-surface-2 px-3 py-2">
                  <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{familyLabel(g.family)}</h4>
                  <span className="text-xs text-muted-foreground tabular-nums">{g.items.length}</span>
                </div>
                <ul className="divide-y">
                  {g.items.map((a) => (
                    <li key={a.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(a.id)}
                        aria-current={selected?.id === a.id ? "true" : undefined}
                        className={cn(
                          "flex w-full items-start gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none",
                          selected?.id === a.id && "bg-primary/5 shadow-[inset_2px_0_0_var(--primary)]"
                        )}
                      >
                        <span
                          className={cn(
                            "mt-1.5 size-2 shrink-0 rounded-full",
                            a.severity === "bloquante" ? "bg-severity-blocking" : a.severity === "importante" ? "bg-severity-major" : "bg-severity-minor"
                          )}
                          aria-hidden
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="font-mono text-[11px] text-muted-foreground">{a.code}</span>
                            {a.status !== "ouverte" && (
                              <Badge variant={a.status === "corrigee" ? "success" : "outline"} className="h-4 px-1.5 text-[10px]">
                                {STATUS_LABELS[a.status]}
                              </Badge>
                            )}
                          </span>
                          <span className="block truncate text-sm font-medium">{a.title}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {a.column_names.length ? a.column_names.join(", ") : "Tout le tableau"} ·{" "}
                            <span className="tabular-nums">{formatNumber(a.affected_rows)}</span> ligne{a.affected_rows > 1 ? "s" : ""}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {selected && (
            <AnomalyDetail
              key={selected.id}
              anomaly={selected}
              projectId={projectId}
              datasetId={datasetId}
              onStatus={(s) => setOverrides((o) => ({ ...o, [selected.id]: s }))}
            />
          )}
        </div>
      )}
    </section>
  )
}

function AnomalyDetail({
  anomaly: a,
  projectId,
  datasetId,
  onStatus,
}: {
  anomaly: AnomalyItem
  projectId: string
  datasetId: string
  onStatus: (s: AnomalyStatus) => void
}) {
  const [pending, startTransition] = useTransition()
  const exampleCols = Array.from(new Set(a.examples.flatMap((e) => Object.keys(e.values ?? {}))))
  const hasSuggestion = a.examples.some((e) => e.suggestion !== undefined && e.suggestion !== null)

  const setStatus = (next: "ouverte" | "ignoree") =>
    startTransition(async () => {
      const res = await setAnomalyStatusAction(a.id, next)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      onStatus(next)
      toast.success(next === "ignoree" ? "Anomalie ignorée." : "Anomalie rouverte.")
    })

  return (
    <article className="h-fit space-y-5 rounded-xl border bg-card p-5 shadow-soft lg:sticky lg:top-4" aria-labelledby={`anomaly-${a.id}`}>
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{a.code}</span>
          <Badge variant={SEVERITY_BADGE[a.severity]} title={SEVERITY_HINTS[a.severity]}>
            {SEVERITY_LABELS[a.severity]}
          </Badge>
          <Badge variant="outline">{familyLabel(a.family)}</Badge>
          {a.safe && (
            <Badge variant="success">
              <SparklesIcon />
              Correction sûre
            </Badge>
          )}
          {a.status !== "ouverte" && <Badge variant={a.status === "corrigee" ? "success" : "secondary"}>{STATUS_LABELS[a.status]}</Badge>}
        </div>
        <h4 id={`anomaly-${a.id}`} className="text-lg font-semibold tracking-tight">
          {a.title}
        </h4>
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">Colonne(s)</dt>
            <dd className="font-medium">{a.column_names.length ? a.column_names.join(", ") : "Tout le tableau"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Lignes touchées</dt>
            <dd className="font-medium tabular-nums">
              {formatNumber(a.affected_rows)}
              {a.affected_pct !== null && <span className="text-muted-foreground"> ({formatPercent(Number(a.affected_pct) / 100)})</span>}
            </dd>
          </div>
        </dl>
      </header>

      {a.explanation && <p className="text-sm leading-relaxed">{a.explanation}</p>}

      {a.examples.length > 0 && exampleCols.length > 0 && (
        <div className="space-y-2">
          <h5 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Exemples</h5>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-[13px]">
              <thead className="bg-surface-2 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-1.5 font-medium">Ligne</th>
                  {exampleCols.map((c) => (
                    <th key={c} className="px-3 py-1.5 font-medium whitespace-nowrap">
                      {c}
                    </th>
                  ))}
                  {hasSuggestion && <th className="px-3 py-1.5 font-medium">Valeur proposée</th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {a.examples.slice(0, 10).map((e, i) => (
                  <tr key={i}>
                    <td className="px-3 py-1.5 text-muted-foreground tabular-nums">{typeof e.row === "number" ? e.row + 1 : "—"}</td>
                    {exampleCols.map((c) => (
                      <td key={c} className="max-w-56 truncate px-3 py-1.5 font-mono text-xs">
                        {cellText(e.values?.[c])}
                      </td>
                    ))}
                    {hasSuggestion && <td className="px-3 py-1.5 font-mono text-xs text-success">{e.suggestion == null ? "—" : cellText(e.suggestion)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">Les valeurs personnelles sont masquées dans les exemples.</p>
        </div>
      )}

      {a.suggested_steps.length > 0 && (
        <div className="space-y-2">
          <h5 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Correction proposée</h5>
          <ul className="space-y-1.5">
            {a.suggested_steps.map((s, i) => (
              <li key={i} className="flex items-start gap-2 text-sm">
                <WandSparklesIcon className="mt-0.5 size-4 shrink-0 text-primary" />
                <span>{s.effect ?? "Correction automatique disponible"}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <footer className="flex flex-wrap gap-2 border-t pt-4">
        {a.status === "ouverte" && a.suggested_steps.length > 0 && (
          <Link
            href={`/projets/${projectId}/corrections?jeu=${datasetId}&anomalie=${a.id}`}
            className={cn(buttonVariants({ variant: "default" }), "h-9")}
          >
            Corriger
            <ArrowRightIcon data-icon="inline-end" />
          </Link>
        )}
        {a.row_count > 0 && (
          <Link
            href={`/projets/${projectId}/donnees/${datasetId}?anomalie=${a.id}`}
            className={cn(buttonVariants({ variant: "outline" }), "h-9")}
          >
            <TableIcon data-icon="inline-start" />
            Voir les lignes
          </Link>
        )}
        {a.status === "ouverte" ? (
          <Button variant="ghost" className="h-9" disabled={pending} onClick={() => setStatus("ignoree")}>
            {pending ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <EyeOffIcon data-icon="inline-start" />}
            Ignorer
          </Button>
        ) : (
          <Button variant="ghost" className="h-9" disabled={pending} onClick={() => setStatus("ouverte")}>
            {pending ? (
              <Loader2Icon className="animate-spin" data-icon="inline-start" />
            ) : a.status === "ignoree" ? (
              <EyeIcon data-icon="inline-start" />
            ) : (
              <RotateCcwIcon data-icon="inline-start" />
            )}
            Rouvrir
          </Button>
        )}
      </footer>
    </article>
  )
}
