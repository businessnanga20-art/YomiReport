"use client"

import { useState, useTransition } from "react"
import { CheckIcon, CopyIcon, KeyRoundIcon, Link2Icon, Loader2Icon, Share2Icon, ShieldOffIcon } from "lucide-react"
import { toast } from "sonner"

import { Field, FormAlert } from "@/components/forms/field"
import { PasswordInput } from "@/components/forms/password-input"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { formatDate } from "@/lib/format"
import { createShareAction, revokeShareAction } from "./actions"
import type { ShareLinkView, ShareTarget } from "./types"

export type { ShareLinkView }

/** Liens de partage en lecture seule : expiration et mot de passe facultatifs, révocation. */
export function ShareDialog({ target, links: initialLinks, what = "ce tableau de bord" }: { target: ShareTarget; links: ShareLinkView[]; what?: string }) {
  const [open, setOpen] = useState(false)
  const [origin, setOrigin] = useState("")
  const [links, setLinks] = useState(initialLinks)
  const [expiresAt, setExpiresAt] = useState("")
  const [password, setPassword] = useState("")
  const [embed, setEmbed] = useState(false)
  const [sites, setSites] = useState("")
  const [theme, setTheme] = useState<"clair" | "sombre">("clair")
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [copied, setCopied] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const active = links.filter((l) => !l.revoked && !l.expired)
  const url = (l: ShareLinkView) =>
    l.embed
      ? `<iframe src="${origin}/integration/${l.token}" width="100%" height="700" style="border:0" loading="lazy" title="YomiReport"></iframe>`
      : `${origin}/partage/${l.token}`

  async function copy(l: ShareLinkView) {
    try {
      await navigator.clipboard.writeText(url(l))
      setCopied(l.id)
      toast.success(l.embed ? "Code copié dans le presse-papiers." : "Lien copié dans le presse-papiers.")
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
      const res = await createShareAction(target, { expiresAt: expiresAt || null, password: password || null, embed, sites, theme })
      if (!res.ok || !res.data) {
        setError(res.ok ? "Le lien n'a pas pu être créé." : res.error)
        if (!res.ok) setFieldErrors(res.fieldErrors ?? {})
        return
      }
      setLinks((l) => [res.data!, ...l])
      setPassword("")
      setExpiresAt("")
      toast.success(res.message ?? "Lien créé.")
      void copy(res.data)
    })
  }

  function revoke(id: string) {
    start(async () => {
      const res = await revokeShareAction(target, id)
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
            Toute personne disposant du lien pourra consulter {what}, sans compte et sans pouvoir le modifier. Les membres « Lecteur » de votre organisation y ont déjà accès.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={create} className="grid gap-3 rounded-lg border bg-muted/30 p-3">
          <FormAlert message={error} />
          <Field id="share-mode" label="Utilisation">
            <NativeSelect id="share-mode" className="[&_select]:h-9" value={embed ? "embed" : "link"} onChange={(e) => setEmbed(e.target.value === "embed")}>
              <option value="link">Lien à envoyer</option>
              <option value="embed">Intégration sur un site web</option>
            </NativeSelect>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="share-expiry" label="Expiration (facultatif)" error={fieldErrors.expiresAt} hint="Sans date, le lien reste actif jusqu'à sa désactivation.">
              <Input id="share-expiry" type="date" className="h-9" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
            </Field>
            {!embed && <Field id="share-password" label="Mot de passe (facultatif)" error={fieldErrors.password} hint="6 caractères au minimum.">
              <PasswordInput id="share-password" className="h-9" value={password} autoComplete="new-password" onChange={(e) => setPassword(e.target.value)} />
            </Field>}
            {embed && (
              <Field id="share-theme" label="Couleurs">
                <NativeSelect id="share-theme" className="[&_select]:h-9" value={theme} onChange={(e) => setTheme(e.target.value as typeof theme)}>
                  <option value="clair">Fond clair</option>
                  <option value="sombre">Fond sombre</option>
                </NativeSelect>
              </Field>
            )}
          </div>
          {embed && (
            <Field id="share-sites" label="Sites autorisés" error={fieldErrors.sites} hint="Un site par ligne. Ailleurs, le contenu refuse de s'afficher.">
              <Textarea id="share-sites" rows={2} value={sites} onChange={(e) => setSites(e.target.value)} placeholder="https://www.mon-site.com" />
            </Field>
          )}
          <Button type="submit" disabled={pending} className="justify-self-end">
            {pending ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <Link2Icon data-icon="inline-start" />}
            {embed ? "Créer le code d'intégration" : "Créer un lien"}
          </Button>
        </form>

        <div className="space-y-2">
          <h3 className="text-sm font-medium">Liens existants</h3>
          {links.length === 0 ? (
            <p className="rounded-lg border border-dashed px-4 py-5 text-center text-sm text-muted-foreground">Aucun lien de partage pour le moment.</p>
          ) : (
            <ul className="space-y-2">
              {links.map((l) => {
                const inactive = l.revoked || l.expired
                return (
                  <li key={l.id} className="rounded-lg border p-3">
                    <div className="flex items-center gap-2">
                      <Input readOnly value={url(l)} aria-label="Adresse du lien" className="h-8 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} disabled={inactive} />
                      {!inactive && (
                        <Button type="button" variant="outline" size="icon-sm" onClick={() => copy(l)} aria-label="Copier le lien">
                          {copied === l.id ? <CheckIcon /> : <CopyIcon />}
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
                      {l.embed && <Badge variant="data">{l.embed_sites.map((s) => s.replace(/^https?:\/\//, "")).join(", ")}</Badge>}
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
