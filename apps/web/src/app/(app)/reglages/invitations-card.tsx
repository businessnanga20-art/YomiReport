"use client"

import { useState, useTransition } from "react"
import { CheckIcon, CopyIcon, MailPlusIcon, XIcon } from "lucide-react"
import { toast } from "sonner"

import { Field, FormAlert } from "@/components/forms/field"
import { SubmitButton } from "@/components/forms/submit-button"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { formatDate } from "@/lib/format"
import { ROLE_LABELS, type Role } from "@/lib/roles"
import { useActionForm } from "@/lib/use-action-form"
import { ROLE_OPTIONS, invitationSchema } from "@/lib/validation"
import { inviteMemberAction, revokeInvitationAction } from "./actions"

type Invitation = { id: string; email: string; role: Role; link: string; expiresAt: string; expired: boolean }

function CopyLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={async () => {
        await navigator.clipboard.writeText(link)
        setCopied(true)
        toast.success("Lien copié. Envoyez-le à la personne invitée (e-mail, WhatsApp…).")
        setTimeout(() => setCopied(false), 2000)
      }}
    >
      {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
      {copied ? "Copié" : "Copier le lien"}
    </Button>
  )
}

export function InvitationsCard({ invitations }: { invitations: Invitation[] }) {
  const [lastLink, setLastLink] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const { form, onSubmit, pending: submitting, formError } = useActionForm({
    schema: invitationSchema,
    defaultValues: { email: "", role: "analyst" },
    action: inviteMemberAction,
    onSuccess: ({ data }) => {
      setLastLink(data?.link ?? null)
      form.reset({ email: "", role: form.getValues("role") })
      toast.success("Invitation créée.")
    },
  })
  const { errors } = form.formState
  const roleHint = ROLE_OPTIONS.find((r) => r.value === form.watch("role"))?.hint

  return (
    <Card>
      <CardHeader>
        <CardTitle>Inviter des membres</CardTitle>
        <CardDescription>
          Un lien personnel, valable 7 jours, est créé pour chaque invitation. Copiez-le et transmettez-le à la personne.
        </CardDescription>
      </CardHeader>
      <CardContent className="mt-4 space-y-5">
        <form onSubmit={onSubmit} noValidate className="space-y-3">
          <FormAlert message={formError} />
          <div className="grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-start">
            <Field id="invite-email" label="Adresse e-mail" error={errors.email?.message}>
              <Input id="invite-email" type="email" className="h-9" placeholder="collegue@organisation.com" aria-invalid={Boolean(errors.email)} {...form.register("email")} />
            </Field>
            <Field id="invite-role" label="Rôle" error={errors.role?.message}>
              <NativeSelect id="invite-role" className="[&_select]:h-9" {...form.register("role")}>
                {ROLE_OPTIONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <div className="sm:pt-[22px]">
              <SubmitButton pending={submitting} pendingLabel="Création…">
                <MailPlusIcon data-icon="inline-start" />
                Inviter
              </SubmitButton>
            </div>
          </div>
          {roleHint && <p className="text-xs text-muted-foreground">{roleHint}</p>}
        </form>

        {lastLink && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 p-3">
            <code className="min-w-0 flex-1 truncate font-mono text-xs">{lastLink}</code>
            <CopyLink link={lastLink} />
          </div>
        )}

        <div>
          <h3 className="mb-2 text-sm font-medium">Invitations en attente</h3>
          {invitations.length === 0 ? (
            <p className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
              Aucune invitation en attente.
            </p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {invitations.map((inv) => {
                const expired = inv.expired
                return (
                  <li key={inv.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{inv.email}</p>
                      <p className="text-xs text-muted-foreground">
                        {ROLE_LABELS[inv.role]} · {expired ? "expirée le" : "expire le"} {formatDate(inv.expiresAt)}
                      </p>
                    </div>
                    {!expired && <CopyLink link={inv.link} />}
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Annuler l'invitation de ${inv.email}`}
                      disabled={pending}
                      onClick={() =>
                        startTransition(async () => {
                          const r = await revokeInvitationAction(inv.id)
                          if (r.ok) toast.success(r.message)
                          else toast.error(r.error)
                        })
                      }
                    >
                      <XIcon />
                    </Button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
