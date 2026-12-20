"use client"

import { useState, useTransition } from "react"
import { CheckCircle2Icon, Loader2Icon, ShieldAlertIcon, TagsIcon } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { SEMANTIC_ROLES, typeLabel } from "@/lib/quality"
import { DOMAINS } from "@/lib/validation"
import { saveColumnRolesAction } from "../quality-actions"
import { RerunAuditButton } from "./rerun-audit-button"

export type RoleColumn = {
  id: string
  name: string
  detected_type: string | null
  semantic_role: string | null
  role_confirmed: boolean
  is_sensitive: boolean
  missing_rate: number | null
}

/** Écran de confirmation des rôles sémantiques (section 5.4). */
export function ColumnRolesDialog({
  datasetId,
  columns,
  domain,
}: {
  datasetId: string
  columns: RoleColumn[]
  domain: string | null
}) {
  const [open, setOpen] = useState(false)
  const [saved, setSaved] = useState(false)
  const [values, setValues] = useState(() =>
    Object.fromEntries(columns.map((c) => [c.id, { role: c.semantic_role ?? "autre", sensitive: c.is_sensitive }]))
  )
  const [dom, setDom] = useState(domain ?? "autre")
  const [pending, startTransition] = useTransition()
  const confirmed = columns.filter((c) => c.role_confirmed).length

  const save = () =>
    startTransition(async () => {
      const res = await saveColumnRolesAction(datasetId, {
        domain: dom,
        columns: columns.map((c) => ({ id: c.id, role: values[c.id].role, sensitive: values[c.id].sensitive })),
      })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setSaved(true)
      toast.success("Rôles confirmés.")
    })

  return (
    <>
      <Button variant="outline" className="h-9" onClick={() => {
          setSaved(false)
          setOpen(true)
        }}>
        <TagsIcon data-icon="inline-start" />
        Rôles des colonnes
        {confirmed < columns.length && (
          <Badge variant="major" className="ml-1">
            {columns.length - confirmed} à confirmer
          </Badge>
        )}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Rôle de chaque colonne</DialogTitle>
            <DialogDescription>
              YomiReport a deviné le rôle de chaque colonne à partir de son nom et de son contenu. Confirmez ou corrigez : ces rôles
              guident les contrôles (âge plausible, salaire positif…), les indicateurs et l&apos;assistant.
            </DialogDescription>
          </DialogHeader>

          {saved ? (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <CheckCircle2Icon className="size-10 text-success" />
              <p className="font-medium">Rôles enregistrés</p>
              <p className="max-w-md text-sm text-muted-foreground">
                Relancez l&apos;audit pour que les contrôles tiennent compte de ces rôles.
              </p>
              <div className="flex gap-2">
                <Button variant="ghost" className="h-9" onClick={() => setOpen(false)}>
                  Plus tard
                </Button>
                <RerunAuditButton datasetId={datasetId} variant="default" />
              </div>
            </div>
          ) : (
            <div className="min-h-0 space-y-4 overflow-y-auto pr-1">
              <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-surface-2 p-3">
                <Label htmlFor="dataset-domain" className="text-sm">
                  Domaine du jeu de données
                </Label>
                <NativeSelect id="dataset-domain" className="w-56" value={dom} onChange={(e) => setDom(e.target.value)}>
                  {DOMAINS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="overflow-hidden rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-surface-2 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Colonne</th>
                      <th className="px-3 py-2 font-medium">Type détecté</th>
                      <th className="px-3 py-2 font-medium">Rôle</th>
                      <th className="px-3 py-2 text-center font-medium">Sensible</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {columns.map((c) => (
                      <tr key={c.id}>
                        <td className="max-w-56 px-3 py-2">
                          <span className="block truncate font-medium">{c.name}</span>
                          <span className="text-xs text-muted-foreground">
                            {c.role_confirmed ? "Confirmé" : "Proposé automatiquement"}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">{typeLabel(c.detected_type)}</td>
                        <td className="px-3 py-2">
                          <NativeSelect
                            aria-label={`Rôle de la colonne ${c.name}`}
                            className="w-52"
                            value={values[c.id].role}
                            onChange={(e) => setValues((v) => ({ ...v, [c.id]: { ...v[c.id], role: e.target.value } }))}
                          >
                            {SEMANTIC_ROLES.map((r) => (
                              <option key={r.value} value={r.value}>
                                {r.label}
                              </option>
                            ))}
                          </NativeSelect>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <input
                            type="checkbox"
                            className="size-4 accent-primary"
                            aria-label={`Colonne ${c.name} sensible`}
                            checked={values[c.id].sensitive}
                            onChange={(e) => setValues((v) => ({ ...v, [c.id]: { ...v[c.id], sensitive: e.target.checked } }))}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="flex items-start gap-2 text-xs text-muted-foreground">
                <ShieldAlertIcon className="mt-0.5 size-3.5 shrink-0" />
                Une colonne sensible voit ses valeurs masquées dans les exemples, les rapports et les échanges avec l&apos;IA.
              </p>
            </div>
          )}

          {!saved && (
            <DialogFooter>
              <Button variant="outline" className="h-9" onClick={() => setOpen(false)}>
                Annuler
              </Button>
              <Button className="h-9" onClick={save} disabled={pending}>
                {pending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
                Confirmer les rôles
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
