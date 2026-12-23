"use client"

import { useState } from "react"
import { CheckIcon, PhoneIcon, SmartphoneIcon } from "lucide-react"
import { toast } from "sonner"

import { Field, FormAlert } from "@/components/forms/field"
import { SubmitButton } from "@/components/forms/submit-button"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { declarePaymentSchema } from "@/lib/billing-schemas"
import { useActionForm } from "@/lib/use-action-form"
import { cn } from "@/lib/utils"
import { declarePaymentAction } from "./actions"

export type ChooserPeriod = 1 | 3 | 12

export type ChooserPlan = {
  code: string
  name: string
  features: string[]
  /** Par durée : prix formaté, équivalent indicatif, remise. null = prix non défini. */
  offers: Record<ChooserPeriod, { price: string; equivalent: string | null; discount: number | null } | null>
}

const PERIODS: { months: ChooserPeriod; label: string }[] = [
  { months: 1, label: "1 mois" },
  { months: 3, label: "3 mois" },
  { months: 12, label: "12 mois" },
]

export function PlanChooser({
  plans,
  currentPlanCode,
  currentActive,
  orangeMoneyNumber,
  orangeMoneyHolder,
  hasPendingPayment,
}: {
  plans: ChooserPlan[]
  currentPlanCode: string
  currentActive: boolean
  orangeMoneyNumber: string | null
  orangeMoneyHolder: string | null
  hasPendingPayment: boolean
}) {
  const [period, setPeriod] = useState<ChooserPeriod>(1)
  const [selected, setSelected] = useState<ChooserPlan | null>(null)

  // Seules les durées qui ont un prix sont proposées.
  const periods = PERIODS.filter((p) => p.months === 1 || plans.some((pl) => pl.offers[p.months]))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Durée de l'abonnement">
        {periods.map((p) => {
          const best = Math.max(...plans.map((pl) => pl.offers[p.months]?.discount ?? 0))
          return (
            <button
              key={p.months}
              type="button"
              role="radio"
              aria-checked={period === p.months}
              onClick={() => setPeriod(p.months)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors",
                period === p.months ? "border-primary bg-primary/5 text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {p.label}
              {best > 0 && <span className="text-xs text-success">−{best} %</span>}
            </button>
          )
        })}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {plans.map((plan) => {
          const offer = plan.offers[period]
          const isCurrent = plan.code === currentPlanCode && currentActive
          return (
            <div
              key={plan.code}
              className={cn(
                "flex flex-col rounded-xl border bg-card p-5 shadow-soft",
                isCurrent && "border-primary/40 ring-1 ring-primary/20"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold">{plan.name}</h3>
                {isCurrent && <Badge variant="outline">Formule actuelle</Badge>}
              </div>
              <div className="mt-3 min-h-14">
                {offer ? (
                  <>
                    <p className="text-2xl font-semibold tracking-tight tabular-nums">
                      {offer.price}
                      <span className="ml-1 text-sm font-normal text-muted-foreground">
                        / {PERIODS.find((p) => p.months === period)?.label}
                      </span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {offer.equivalent && <>{offer.equivalent} (indicatif) · </>}
                      {offer.discount ? <span className="text-success">Remise de {offer.discount} %</span> : "Prépayé, sans renouvellement automatique"}
                    </p>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">Prix à définir : contactez-nous pour cette formule.</p>
                )}
              </div>
              <ul className="mt-4 flex-1 space-y-1.5 text-sm">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <CheckIcon className="mt-0.5 size-4 shrink-0 text-brand-accent" aria-hidden />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              <Button
                className="mt-5 h-9"
                disabled={!offer || hasPendingPayment}
                onClick={() => setSelected(plan)}
              >
                {isCurrent ? "Prolonger" : "Choisir cette formule"}
              </Button>
            </div>
          )
        })}
      </div>
      {hasPendingPayment && (
        <p className="text-sm text-muted-foreground">
          Un paiement est en attente de vérification : vous pourrez en déclarer un autre une fois celui-ci traité.
        </p>
      )}

      {selected && selected.offers[period] && (
        <DeclareDialog
          key={`${selected.code}-${period}`}
          plan={selected}
          period={period}
          orangeMoneyNumber={orangeMoneyNumber}
          orangeMoneyHolder={orangeMoneyHolder}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  )
}

function DeclareDialog({
  plan,
  period,
  orangeMoneyNumber,
  orangeMoneyHolder,
  onClose,
}: {
  plan: ChooserPlan
  period: ChooserPeriod
  orangeMoneyNumber: string | null
  orangeMoneyHolder: string | null
  onClose: () => void
}) {
  const offer = plan.offers[period]!
  const { form, onSubmit, pending, formError } = useActionForm({
    schema: declarePaymentSchema,
    defaultValues: { planCode: plan.code, periodMonths: period, reference: "", phone: "" },
    action: declarePaymentAction,
    onSuccess: ({ message }) => {
      toast.success(message ?? "Paiement déclaré.")
      onClose()
    },
  })
  const { errors } = form.formState

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Payer par Orange Money</DialogTitle>
          <DialogDescription>
            Formule {plan.name} · {period} mois
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border bg-surface-2 p-4">
          <p className="text-xs text-muted-foreground">Montant à payer</p>
          <p className="text-2xl font-semibold tabular-nums">{offer.price}</p>
          {offer.equivalent && <p className="text-sm text-muted-foreground">{offer.equivalent} (indicatif)</p>}
          <div className="mt-3 flex items-start gap-2 text-sm">
            <SmartphoneIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
            {orangeMoneyNumber ? (
              <div>
                <p>
                  Envoyez ce montant au numéro Orange Money{" "}
                  <span className="font-mono font-semibold">{orangeMoneyNumber}</span>
                </p>
                {orangeMoneyHolder && <p className="text-muted-foreground">Bénéficiaire : {orangeMoneyHolder}</p>}
              </div>
            ) : (
              <p className="text-severity-major">Numéro Orange Money non configuré. Le paiement sera ouvert prochainement.</p>
            )}
          </div>
        </div>

        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Effectuez le transfert depuis votre téléphone.</li>
          <li>Notez la référence de transaction reçue par SMS.</li>
          <li>Saisissez-la ci-dessous : nous vérifions le paiement puis activons votre abonnement.</li>
        </ol>

        <form onSubmit={onSubmit} noValidate className="grid gap-3">
          <FormAlert message={formError} />
          <Field id="om-reference" label="Référence de la transaction" error={errors.reference?.message}>
            <Input
              id="om-reference"
              className="h-9 font-mono"
              autoComplete="off"
              placeholder="Ex. PP231218.1530.A12345"
              aria-invalid={Boolean(errors.reference)}
              {...form.register("reference")}
            />
          </Field>
          <Field id="om-phone" label="Numéro ayant payé (facultatif)" error={errors.phone?.message}>
            <div className="relative">
              <PhoneIcon className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden />
              <Input id="om-phone" type="tel" className="h-9 pl-8" placeholder="+224 6XX XX XX XX" {...form.register("phone")} />
            </div>
          </Field>

        <DialogFooter className="mt-2">
          <Button variant="outline" className="h-9" onClick={onClose} type="button">
            Annuler
          </Button>
          <SubmitButton pending={pending} pendingLabel="Envoi…" disabled={!orangeMoneyNumber} className="h-9">
            Déclarer le paiement
          </SubmitButton>
        </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
