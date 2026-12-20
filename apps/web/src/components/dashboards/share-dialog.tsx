"use client"

import { useState, useTransition } from "react"
import { CheckIcon, CopyIcon, KeyRoundIcon, Link2Icon, Loader2Icon, Share2Icon, ShieldOffIcon } from "lucide-react"
import { toast } from "sonner"

import { type ShareLinkView, createShareLinkAction, revokeShareLinkAction } from "@/app/(app)/projets/[projectId]/tableaux-de-bord/actions"
import { Field, FormAlert } from "@/components/forms/field"
import { PasswordInput } from "@/components/forms/password-input"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { formatDate } from "@/lib/format"

/** Liens de partage en lecture seule : expiration et mot de passe facultatifs, révocation. */
export function ShareDialog({ dashboardId, links: initialLinks }: { dashboardId: string; links: ShareLinkView[] }) {
  const [open, setOpen] = useState(false)
  const [origin, setOrigin] = useState("")
  const [links, setLinks] = useState(initialLinks)
  const [expiresAt, setExpiresAt] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [copied, setCopied] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const active = links.filter((l) => !l.revoked && !l.expired)
  const url = (token: string) => `${origin}/partage/${token}`

  async function copy(token: string) {
    try {
      await navigator.clipboard.writeText(url(token))
      setCopied(token)
      toast.success("Lien copié dans le presse-papiers.")
      setTimeout(() => setCopied(null), 2000)
    } catch {
      toast.error("Copie impossible : sélectionnez le lien et copiez-le manuellement.")
    }
  }

  function create(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setFieldErrors({})
    start(async () => {
      const res = await createShareLinkAction(dashboardId, { expiresAt: expiresAt || null, password: password || null })
      if (!res.ok || !res.data) {
        setError(res.ok ? "Le lien n'a pas pu être créé." : res.error)
        if (!res.ok) setFieldErrors(res.fieldErrors ?? {})
        return
      }
      setLinks((l) => [res.data!, ...l])
      setPassword("")
      setExpiresAt("")
      toast.success(res.message ?? "Lien créé.")
      void copy(res.data.token)
    })
  }

  function revoke(id: string) {
    start(async () => {
      const res = await revokeShareLinkAction(dashboardId, id)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setLinks((l) => l.map((x) => (x.id === id ? { ...x, revoked: true } : x)))
      toast.success(res.message ?? "Lien désactivé.")
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) setOrigin(window.location.origin)
      }}
    >
      <DialogTrigger render={<Button variant="outline" className="h-9" />}>
        <Share2Icon data-icon="inline-start" />
        Partager
        {active.length > 0 && <Badge variant="secondary">{active.length}</Badge>}
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Partager en lecture seule</DialogTitle>
          <DialogDescription>
            Toute personne disposant du lien pourra consulter ce tableau de bord, sans compte et sans pouvoir le modifier. Les membres « Lecteur » de votre organisation y ont déjà accès.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={create} className="grid gap-3 rounded-lg border bg-muted/30 p-3">
          <FormAlert message={error} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="share-expiry" label="Expiration (facultatif)" error={fieldErrors.expiresAt} hint="Sans date, le lien reste actif jusqu'à sa désactivation.">
              <Input id="share-expiry" type="date" className="h-9" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
            </Field>
            <Field id="share-password" label="Mot de passe (facultatif)" error={fieldErrors.password} hint="6 caractères au minimum.">
              <PasswordInput id="share-password" className="h-9" value={password} autoComplete="new-password" onChange={(e) => setPassword(e.target.value)} />
            </Field>
          </div>
          <Button type="submit" disabled={pending} className="justify-self-end">
            {pending ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <Link2Icon data-icon="inline-start" />}
            Créer un lien
          </Button>
        </form>

        <div className="space-y-2">
          <h3 className="text-sm font-medium">Liens existants</h3>
          {links.length === 0 ? (
            <p className="rounded-lg border border-dashed px-4 py-5 text-center text-sm text-muted-foreground">Aucun lien de partage pour ce tableau de bord.</p>
          ) : (
            <ul className="space-y-2">
              {links.map((l) => {
                const inactive = l.revoked || l.expired
                return (
                  <li key={l.id} className="rounded-lg border p-3">
                    <div className="flex items-center gap-2">
                      <Input readOnly value={url(l.token)} aria-label="Adresse du lien" className="h-8 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} disabled={inactive} />
                      {!inactive && (
                        <Button type="button" variant="outline" size="icon-sm" onClick={() => copy(l.token)} aria-label="Copier le lien">
                          {copied === l.token ? <CheckIcon /> : <CopyIcon />}
                        </Button>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      {l.revoked ? (
                        <Badge variant="outline">Désactivé</Badge>
                      ) : l.expired ? (
                        <Badge variant="outline">Expiré</Badge>
                      ) : (
                        <Badge variant="success">Actif</Badge>
                      )}
                      {l.has_password && (
                        <Badge variant="secondary">
                          <KeyRoundIcon />
                          Mot de passe
                        </Badge>
                      )}
                      <span>{l.expires_at ? `Expire le ${formatDate(l.expires_at)}` : "Sans expiration"}</span>
                      <span>· créé le {formatDate(l.created_at)}</span>
                      {!inactive && (
                        <Button type="button" variant="ghost" size="xs" className="ml-auto text-destructive hover:text-destructive" onClick={() => revoke(l.id)} disabled={pending}>
                          <ShieldOffIcon data-icon="inline-start" />
                          Désactiver
                        </Button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
