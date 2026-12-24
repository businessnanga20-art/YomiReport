"use client"

import { useState, useTransition } from "react"
import { HistoryIcon } from "lucide-react"
import { toast } from "sonner"

import { type AlertInput, previewAlertAction, saveAlertAction } from "@/app/(app)/projets/[projectId]/alertes/actions"
import { Field, FormAlert } from "@/components/forms/field"
import { SubmitButton } from "@/components/forms/submit-button"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { cn } from "@/lib/utils"
import {
  type AlertIndicator,
  type AlertPreview,
  type AlertRecord,
  CONDITIONS,
  CONDITION_LABELS,
  type Condition,
  GRANULARITIES,
  GRANULARITY_LABELS,
  type Granularity,
} from "./types"

type Props = { projectId: string; indicators: AlertIndicator[]; alert: AlertRecord | null; open: boolean; onOpenChange: (open: boolean) => void }

export function AlertDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle>{props.alert ? "Modifier l'alerte" : "Nouvelle alerte"}</DialogTitle>
          <DialogDescription>Choisissez un indicateur et ce qui doit vous alerter. Vous pouvez tester la règle sur votre historique avant de l&apos;activer.</DialogDescription>
        </DialogHeader>
        <AlertForm {...props} />
      </DialogContent>
    </Dialog>
  )
}

/** Monté à chaque ouverture : repart de l'alerte modifiée ou des valeurs par défaut. */
function AlertForm({ projectId, indicators, alert, onOpenChange }: Props) {
  const [indicatorId, setIndicatorId] = useState(alert?.indicatorId ?? indicators[0]?.id ?? "")
  const indicator = indicators.find((i) => i.id === indicatorId)
  const [name, setName] = useState<string | null>(alert?.name ?? null)
  const [condition, setCondition] = useState<Condition>(alert?.condition ?? "below")
  const [threshold, setThreshold] = useState(alert?.threshold != null ? String(alert.threshold).replace(".", ",") : "")
  const [dateColumn, setDateColumn] = useState(alert ? (alert.dateColumn ?? "") : (indicator?.defaultDateColumn ?? ""))
  const [granularity, setGranularity] = useState<Granularity>(alert?.granularity ?? "month")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ key: string; data: AlertPreview } | null>(null)
  const [testing, startTest] = useTransition()
  const [saving, startSave] = useTransition()

  const change = condition.startsWith("change")
  const needsDate = change || condition === "no_data"
  const unit = change || indicator?.format === "pourcentage" ? "%" : (indicator?.unit ?? "")
  const shownName = name ?? indicator?.name ?? ""

  const values = (): AlertInput => {
    const n = Number(threshold.replace(/[\s\u00a0\u202f]/g, "").replace(",", "."))
    return {
      indicatorId,
      name: shownName,
      condition,
      threshold: threshold.trim() && Number.isFinite(n) ? n : null,
      dateColumn: dateColumn || null,
      granularity: dateColumn ? granularity : null,
    }
  }
  // Le nom ne change pas le résultat du test.
  const key = JSON.stringify({ ...values(), name: "" })
  const shown = preview?.key === key ? preview.data : null

  const report = (res: { error: string; fieldErrors?: Record<string, string> }) => {
    setErrors(res.fieldErrors ?? {})
    setFormError(res.fieldErrors ? null : res.error)
  }

  const test = () =>
    startTest(async () => {
      const res = await previewAlertAction(projectId, values())
      if (!res.ok) return report(res)
      setErrors({})
      setFormError(null)
      setPreview({ key, data: res.data! })
    })

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    startSave(async () => {
      const res = await saveAlertAction(projectId, alert?.id ?? null, values())
      if (!res.ok) return report(res)
      toast.success(res.message)
      onOpenChange(false)
    })
  }

  return (
    <form onSubmit={save} noValidate className="space-y-4">
      <FormAlert message={formError} />
      <Field id="alert-indicator" label="Indicateur surveillé" error={errors.indicatorId}>
        <NativeSelect
          id="alert-indicator"
          value={indicatorId}
          onChange={(e) => {
            const next = indicators.find((i) => i.id === e.target.value)
            setIndicatorId(e.target.value)
            if (next && !next.dateColumns.includes(dateColumn)) setDateColumn(next.defaultDateColumn ?? "")
          }}
        >
          {indicators.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <div className="grid items-start gap-4 sm:grid-cols-[1fr_10rem]">
        <Field id="alert-condition" label="M'alerter quand" error={errors.condition}>
          <NativeSelect
            id="alert-condition"
            value={condition}
            onChange={(e) => {
              const next = e.target.value as Condition
              setCondition(next)
              if (next !== "above" && next !== "below" && !dateColumn) setDateColumn(indicator?.defaultDateColumn ?? "")
            }}
          >
            {CONDITIONS.map((c) => (
              <option key={c} value={c}>
                {CONDITION_LABELS[c]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {condition !== "no_data" && (
          <Field id="alert-threshold" label={`${change ? "Variation" : "Seuil"}${unit ? ` (${unit})` : ""}`} error={errors.threshold}>
            <Input
              id="alert-threshold"
              className="h-9"
              inputMode="decimal"
              value={threshold}
              aria-invalid={Boolean(errors.threshold)}
              onChange={(e) => setThreshold(e.target.value)}
              placeholder={change ? "20" : ""}
            />
          </Field>
        )}
      </div>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field id="alert-date" label="Colonne de dates" error={errors.dateColumn} hint={indicator && !indicator.dateColumns.length ? "Ce jeu de données n'a pas de date." : undefined}>
          <NativeSelect id="alert-date" value={dateColumn} onChange={(e) => setDateColumn(e.target.value)}>
            {(!needsDate || !dateColumn) && <option value="">Aucune (toutes les données)</option>}
            {indicator?.dateColumns.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {dateColumn && (
          <Field id="alert-granularity" label="Fréquence" error={errors.granularity} hint="Seules les périodes terminées sont contrôlées.">
            <NativeSelect id="alert-granularity" value={granularity} onChange={(e) => setGranularity(e.target.value as Granularity)}>
              {GRANULARITIES.map((g) => (
                <option key={g} value={g}>
                  {GRANULARITY_LABELS[g]}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
      </div>
      <Field id="alert-name" label="Nom de l'alerte" error={errors.name}>
        <Input id="alert-name" className="h-9" maxLength={200} value={shownName} aria-invalid={Boolean(errors.name)} onChange={(e) => setName(e.target.value)} />
      </Field>

      <div aria-live="polite">{shown && <PreviewPanel preview={shown} />}</div>

      <DialogFooter>
        <Button type="button" variant="outline" className="h-9 sm:mr-auto" onClick={test} disabled={testing || saving}>
          <HistoryIcon data-icon="inline-start" />
          {testing ? "Test en cours…" : "Tester sur l'historique"}
        </Button>
        <Button type="button" variant="outline" className="h-9" onClick={() => onOpenChange(false)}>
          Annuler
        </Button>
        <SubmitButton pending={saving} className="h-9">
          {alert ? "Enregistrer" : "Activer l'alerte"}
        </SubmitButton>
      </DialogFooter>
    </form>
  )
}

function PreviewPanel({ preview }: { preview: AlertPreview }) {
  const { series, fired_count: fired } = preview
  const max = Math.max(...series.map((s) => Math.abs(s.value ?? 0)), 0)
  const names = series.filter((s) => s.fired).map((s) => s.label)
  return (
    <div className="space-y-3 rounded-lg border bg-muted/30 p-3 text-sm">
      {series.length > 0 ? (
        <>
          <p className="font-medium">
            {fired === 0
              ? `Cette alerte ne se serait jamais déclenchée sur ${series.length} période${series.length > 1 ? "s" : ""}.`
              : `Cette alerte se serait déclenchée ${fired} fois sur ${series.length} période${series.length > 1 ? "s" : ""}.`}
          </p>
          <div className="flex h-20 items-end gap-0.5" aria-hidden>
            {series.map((s) => (
              <div key={s.key} title={`${s.label}${s.fired ? " : alerte" : ""}`} className="flex h-full min-w-0 flex-1 items-end">
                <div
                  className={cn("w-full rounded-t-sm", s.fired ? "bg-severity-blocking" : "bg-primary/35")}
                  style={{ height: `${s.value === null || !max ? 4 : Math.max(4, (Math.abs(s.value) / max) * 100)}%` }}
                />
              </div>
            ))}
          </div>
          {names.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Périodes concernées : {names.slice(-6).join(", ")}
              {names.length > 6 ? `, et ${names.length - 6} plus anciennes` : ""}.
            </p>
          )}
          {fired > series.length / 3 && series.length >= 6 && (
            <p className="text-xs text-severity-major">Cette règle se déclenche souvent : un seuil plus strict éviterait les fausses alertes.</p>
          )}
        </>
      ) : null}
      <p className="text-muted-foreground">Aujourd&apos;hui : {preview.message}</p>
    </div>
  )
}
