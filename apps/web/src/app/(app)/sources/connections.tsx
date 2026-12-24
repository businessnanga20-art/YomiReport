"use client"

import { useMemo, useState, useTransition } from "react"
import Link from "next/link"
import { SearchIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { Field, FormAlert } from "@/components/forms/field"
import { PasswordInput } from "@/components/forms/password-input"
import { SubmitButton } from "@/components/forms/submit-button"
import { ConnectorMark } from "@/components/sources/connector-mark"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { CONNECTORS, CONNECTOR_CATEGORIES, type Connector, connectorFor } from "@/lib/connections"
import { cn } from "@/lib/utils"
import { createConnectionAction, deleteConnectionAction } from "./actions"

export type ConnectionRow = { id: string; kind: string; preset: string; name: string; detail: string | null; createdAt: string; datasets: number }

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()

export function ConnectionsList({ connections, readOnly }: { connections: ConnectionRow[]; readOnly: boolean }) {
  const [pending, start] = useTransition()
  const [open, setOpen] = useState<Connector | null>(null)
  const [search, setSearch] = useState("")
  const shown = useMemo(() => CONNECTORS.filter((c) => plain(`${c.label} ${c.category} ${c.description}`).includes(plain(search.trim()))), [search])

  return (
    <div className="space-y-10">
      {connections.length > 0 && (
        <section aria-labelledby="mine-t" className="space-y-4">
          <h2 id="mine-t" className="text-lg font-semibold tracking-tight">
            Mes connexions
          </h2>
          <ul className="divide-y rounded-xl border bg-card">
            {connections.map((c) => {
              const connector = connectorFor(c.kind, c.preset)
              return (
                <li key={c.id} className="flex items-center gap-4 p-4">
                  <ConnectorMark connector={connector} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{c.name}</p>
                    <p className="truncate text-sm text-muted-foreground">
                      {connector?.label ?? c.kind}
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
              )
            })}
          </ul>
        </section>
      )}

      <section aria-labelledby="all-t" className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="all-t" className="text-lg font-semibold tracking-tight">
            Connecteurs disponibles
          </h2>
          <div className="relative w-full sm:w-72">
            <SearchIcon className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" aria-hidden />
            <Input className="h-9 pl-9" type="search" placeholder="Rechercher un service…" aria-label="Rechercher un connecteur" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
        {shown.length === 0 && <p className="text-sm text-muted-foreground">Aucun connecteur ne correspond à cette recherche.</p>}
        {CONNECTOR_CATEGORIES.map((category) => {
          const items = shown.filter((c) => c.category === category)
          if (!items.length) return null
          return (
            <div key={category} className="space-y-3">
              <h3 className="text-sm font-medium text-muted-foreground">{category}</h3>
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((c) => {
                  const used = connections.filter((x) => connectorFor(x.kind, x.preset)?.id === c.id).length
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => setOpen(c)}
                        className="flex h-full w-full items-start gap-3 rounded-xl border bg-card p-4 text-left shadow-soft transition-colors hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60"
                      >
                        <ConnectorMark connector={c} />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2 font-medium">
                            {c.label}
                            {used > 0 && <Badge variant="secondary">Connecté</Badge>}
                          </span>
                          <span className="mt-0.5 block text-sm text-muted-foreground">{c.description}</span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </section>

      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">{open && <ConnectorForm key={open.id} connector={open} close={() => setOpen(null)} />}</DialogContent>
      </Dialog>
    </div>
  )
}

function ConnectorForm({ connector: c, close }: { connector: Connector; close: () => void }) {
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget))
    setError(null)
    start(async () => {
      const res = await createConnectionAction({ ...f, kind: c.kind, preset: c.id, port: f.port || null, allow_self_signed: f.allow_self_signed === "on" })
      if (!res.ok) return setError(res.error)
      toast.success(res.message)
      close()
    })
  }

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate autoComplete="off">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-3">
          <ConnectorMark connector={c} />
          {c.label}
        </DialogTitle>
        <DialogDescription>{c.kind ? "La connexion est testée avant d'être enregistrée. Vos identifiants sont chiffrés et YomiReport n'écrit dans ce service que si vous programmez un envoi." : c.description}</DialogDescription>
      </DialogHeader>
      <div className="rounded-lg border bg-muted/40 p-4">
        <p className="text-sm font-medium">Marche à suivre</p>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
          {c.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      </div>
      <FormAlert message={error} />
      {c.kind ? (
        <>
          <Field id="cx-name" label="Nom de la connexion">
            <Input id="cx-name" name="name" className="h-9" maxLength={120} defaultValue={c.label} />
          </Field>
          {c.fields.map((f) => (
            <Field key={f.key} id={`cx-${f.key}`} label={f.optional ? `${f.label} (facultatif)` : f.label}>
              <Input id={`cx-${f.key}`} name={f.key} type={f.key === "port" ? "number" : "text"} className="h-9" placeholder={f.placeholder} autoComplete="off" />
            </Field>
          ))}
          <Field id="cx-secret" label={c.secretLabel} hint="Chiffré, puis plus jamais affiché.">
            {c.secretFile ? (
              <Textarea id="cx-secret" name="secret" rows={5} spellCheck={false} className="max-h-48 font-mono text-xs" placeholder={'{ "type": "service_account", … }'} />
            ) : (
              <PasswordInput id="cx-secret" name="secret" className="h-9" autoComplete="new-password" />
            )}
          </Field>
          {(c.kind === "postgresql" || c.kind === "mysql") && (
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
        </>
      ) : (
        <DialogFooter>
          <Link href="/projets" className={cn(buttonVariants(), "h-9")}>
            Ouvrir mes projets
          </Link>
        </DialogFooter>
      )}
    </form>
  )
}
