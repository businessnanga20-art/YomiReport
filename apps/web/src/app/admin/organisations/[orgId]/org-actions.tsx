"use client"

import { useState } from "react"
import { CalendarPlusIcon, PauseCircleIcon, PlayCircleIcon, Trash2Icon } from "lucide-react"

import { Field, FormAlert } from "@/components/forms/field"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { changeOrgPlanAction, deleteOrgAction, extendOrgAction, setOrgSuspendedAction } from "../../actions"
import { useRunAction } from "../../use-run-action"

export function OrgActions({
  orgId,
  orgName,
  suspended,
  planCode,
  defaultEndDate,
  plans,
}: {
  orgId: string
  orgName: string
  suspended: boolean
  planCode: string | null
  /** AAAA-MM-JJ, calculée côté serveur. */
  defaultEndDate: string
  plans: { code: string; name: string }[]
}) {
  const { pending, run } = useRunAction()
  const [plan, setPlan] = useState(planCode ?? "pro")
  const [endDate, setEndDate] = useState(defaultEndDate)
  const [days, setDays] = useState("30")
  const [deleteOpen, setDeleteOpen] = useState(false)

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Changer de formule</CardTitle>
          <CardDescription>Attribue la formule jusqu&apos;à la date choisie (geste commercial, correction…).</CardDescription>
        </CardHeader>
        <CardContent className="mt-4 flex flex-wrap items-end gap-3">
          <Field id="org-plan" label="Formule">
            <NativeSelect id="org-plan" value={plan} onChange={(e) => setPlan(e.target.value)} className="w-40 [&_select]:h-9">
              {plans.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="org-end" label="Échéance">
            <Input id="org-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="h-9 w-44" />
          </Field>
          <Button className="h-9" disabled={pending} onClick={() => run(() => changeOrgPlanAction({ orgId, planCode: plan, endDate }))}>
            Appliquer
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Prolonger</CardTitle>
          <CardDescription>Ajoute des jours à l&apos;échéance actuelle (ou à partir d&apos;aujourd&apos;hui si elle est passée).</CardDescription>
        </CardHeader>
        <CardContent className="mt-4 flex flex-wrap items-end gap-3">
          <Field id="org-days" label="Nombre de jours">
            <Input id="org-days" type="number" min={1} max={3660} value={days} onChange={(e) => setDays(e.target.value)} className="h-9 w-32 tabular-nums" />
          </Field>
          <Button
            variant="outline"
            className="h-9"
            disabled={pending}
            onClick={() => run(() => extendOrgAction(orgId, Number.parseInt(days, 10)))}
          >
            <CalendarPlusIcon data-icon="inline-start" />
            Prolonger
          </Button>
        </CardContent>
      </Card>

      <Card className="border-destructive/30 lg:col-span-2">
        <CardHeader>
          <CardTitle>Zone sensible</CardTitle>
          <CardDescription>
            La suspension met l&apos;organisation en lecture seule sans rien supprimer. La suppression efface définitivement
            l&apos;organisation, ses projets, ses fichiers et ses factures.
          </CardDescription>
        </CardHeader>
        <CardContent className="mt-4 flex flex-wrap gap-3">
          {suspended ? (
            <Button variant="outline" className="h-9" disabled={pending} onClick={() => run(() => setOrgSuspendedAction(orgId, false))}>
              <PlayCircleIcon data-icon="inline-start" />
              Réactiver l&apos;organisation
            </Button>
          ) : (
            <Button
              variant="outline"
              className="h-9"
              disabled={pending}
              onClick={() => {
                if (window.confirm(`Suspendre « ${orgName} » ? Ses membres passeront en lecture seule.`)) {
                  run(() => setOrgSuspendedAction(orgId, true))
                }
              }}
            >
              <PauseCircleIcon data-icon="inline-start" />
              Suspendre
            </Button>
          )}
          <Button variant="destructive" className="h-9" onClick={() => setDeleteOpen(true)}>
            <Trash2Icon data-icon="inline-start" />
            Supprimer définitivement
          </Button>
        </CardContent>
      </Card>

      {deleteOpen && <DeleteDialog orgId={orgId} orgName={orgName} onClose={() => setDeleteOpen(false)} />}
    </div>
  )
}

/** Double confirmation : case à cocher + saisie du nom exact de l'organisation. */
function DeleteDialog({ orgId, orgName, onClose }: { orgId: string; orgName: string; onClose: () => void }) {
  const { pending, run } = useRunAction()
  const [understood, setUnderstood] = useState(false)
  const [name, setName] = useState("")
  const [error, setError] = useState<string | null>(null)
  const ready = understood && name.trim() === orgName.trim()

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Supprimer « {orgName} » ?</DialogTitle>
          <DialogDescription>
            Cette action est irréversible : membres, projets, jeux de données, fichiers, rapports, paiements et factures seront
            effacés.
          </DialogDescription>
        </DialogHeader>
        <FormAlert message={error} />
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-destructive" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
          Je comprends que les données de cette organisation seront perdues définitivement.
        </label>
        <Field id="confirm-name" label={`Pour confirmer, saisissez : ${orgName}`}>
          <Input id="confirm-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" className="h-9" />
        </Field>
        <DialogFooter>
          <Button variant="outline" className="h-9" onClick={onClose}>
            Annuler
          </Button>
          <Button
            variant="destructive"
            className="h-9"
            disabled={!ready || pending}
            onClick={() => {
              setError(null)
              run(async () => {
                const r = await deleteOrgAction({ orgId, confirmName: name })
                if (!r.ok) setError(r.error)
                return r
              })
            }}
          >
            {pending ? "Suppression…" : "Supprimer définitivement"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
