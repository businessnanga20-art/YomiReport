"use client"

import { useState, useTransition } from "react"
import { DatabaseIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { Field, FormAlert } from "@/components/forms/field"
import { PasswordInput } from "@/components/forms/password-input"
import { SubmitButton } from "@/components/forms/submit-button"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { CONNECTION_KINDS, type ConnectionKind, DEFAULT_PORTS, connectionLabel } from "@/lib/connections"
import { createConnectionAction, deleteConnectionAction } from "./actions"

export type ConnectionRow = { id: string; kind: string; name: string; detail: string | null; createdAt: string; datasets: number }

export function ConnectionsList({ connections, readOnly }: { connections: ConnectionRow[]; readOnly: boolean }) {
  const [pending, start] = useTransition()
  const add = !readOnly && <ConnectionDialog />
  if (!connections.length)
    return (
      <EmptyState icon={DatabaseIcon} title="Aucune connexion" description="Reliez une base de données, Airtable, HubSpot ou Slack. Vos identifiants sont vérifiés puis chiffrés." action={add} />
    )
  return (
    <div className="space-y-4">
      <div className="flex justify-end">{add}</div>
      <ul className="divide-y rounded-xl border bg-card">
        {connections.map((c) => (
          <li key={c.id} className="flex items-center gap-4 p-4">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{c.name}</p>
              <p className="truncate text-sm text-muted-foreground">
                {connectionLabel(c.kind)}
                {c.detail ? ` · ${c.detail}` : ""} · ajoutée le {c.createdAt}
                {c.datasets ? ` · ${c.datasets} jeu${c.datasets > 1 ? "x" : ""} de données` : ""}
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={pending || readOnly}
              aria-label={`Supprimer la connexion ${c.name}`}
              onClick={() => {
                if (!window.confirm(`Supprimer la connexion « ${c.name} » ? Les jeux de données qui l'utilisent ne pourront plus être actualisés.`)) return
                start(async () => {
                  const res = await deleteConnectionAction(c.id)
                  if (res.ok) toast.success(res.message)
                  else toast.error(res.error)
                })
              }}
            >
              <Trash2Icon />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ConnectionDialog() {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<ConnectionKind>("postgresql")
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const info = CONNECTION_KINDS.find((k) => k.kind === kind)!

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget))
    setError(null)
    start(async () => {
      const res = await createConnectionAction({ ...f, kind, port: f.port || null, allow_self_signed: f.allow_self_signed === "on" })
      if (!res.ok) return setError(res.error)
      toast.success(res.message)
      setOpen(false)
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button className="h-9" />}>
        <PlusIcon data-icon="inline-start" />
        Nouvelle connexion
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4" noValidate autoComplete="off">
          <DialogHeader>
            <DialogTitle>Nouvelle connexion</DialogTitle>
            <DialogDescription>La connexion est testée avant d&apos;être enregistrée. YomiReport lit les tables que vous choisissez, sans rien y modifier.</DialogDescription>
          </DialogHeader>
          <FormAlert message={error} />
          <Field id="cx-kind" label="Service" hint={info.hint}>
            <NativeSelect id="cx-kind" className="[&_select]:h-9" value={kind} onChange={(e) => setKind(e.target.value as ConnectionKind)}>
              {CONNECTION_KINDS.map((k) => (
                <option key={k.kind} value={k.kind}>
                  {k.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="cx-name" label="Nom">
            <Input id="cx-name" name="name" className="h-9" maxLength={120} placeholder="Ex. Base commerciale" />
          </Field>
          {info.database && (
            <>
              <div className="grid gap-4 sm:grid-cols-[1fr_7rem]">
                <Field id="cx-host" label="Hôte">
                  <Input id="cx-host" name="host" className="h-9" placeholder="base.exemple.com" />
                </Field>
                <Field id="cx-port" label="Port">
                  <Input id="cx-port" name="port" type="number" className="h-9" placeholder={String(DEFAULT_PORTS[kind])} />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="cx-db" label="Base de données">
                  <Input id="cx-db" name="database" className="h-9" />
                </Field>
                <Field id="cx-user" label="Utilisateur">
                  <Input id="cx-user" name="user" className="h-9" autoComplete="off" />
                </Field>
              </div>
            </>
          )}
          <Field id="cx-secret" label={info.secretLabel} hint="Chiffré, puis plus jamais affiché.">
            <PasswordInput id="cx-secret" name="secret" className="h-9" autoComplete="new-password" />
          </Field>
          {(kind === "postgresql" || kind === "mysql") && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="allow_self_signed" className="mt-0.5 size-4 accent-primary" />
              <span>
                Accepter le certificat de mon serveur
                <span className="block text-muted-foreground">À cocher seulement si le test signale un certificat non reconnu : l&apos;échange reste chiffré, mais l&apos;identité du serveur n&apos;est plus vérifiée.</span>
              </span>
            </label>
          )}
          <DialogFooter>
            <SubmitButton pending={pending} pendingLabel="Test de la connexion…">
              Tester et enregistrer
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
