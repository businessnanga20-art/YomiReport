"use client"

import { useActionState } from "react"
import { Loader2Icon, LockIcon } from "lucide-react"

import { Field, FormAlert } from "@/components/forms/field"
import { PasswordInput } from "@/components/forms/password-input"
import { Button } from "@/components/ui/button"
import { type UnlockState, unlockShareAction } from "./actions"

/** Formulaire de mot de passe d'un lien de partage protégé. */
export function PasswordGate({ token, organizationName }: { token: string; organizationName: string }) {
  const [state, action, pending] = useActionState<UnlockState, FormData>(unlockShareAction.bind(null, token), null)
  return (
    <div className="mx-auto w-full max-w-sm py-10">
      <div className="rounded-xl border bg-card p-6 shadow-soft">
        <div className="mb-5 flex size-11 items-center justify-center rounded-xl border bg-muted/40">
          <LockIcon className="size-5 text-primary" aria-hidden />
        </div>
        <h1 className="text-lg font-semibold tracking-tight">Contenu protégé</h1>
        <p className="mt-1 text-sm text-muted-foreground">{organizationName} a protégé ce contenu par un mot de passe. Saisissez-le pour continuer.</p>
        <form action={action} className="mt-5 grid gap-4">
          <FormAlert message={state?.error} />
          <Field id="share-pass" label="Mot de passe">
            <PasswordInput id="share-pass" name="password" autoComplete="current-password" required autoFocus aria-invalid={Boolean(state?.error)} />
          </Field>
          <Button type="submit" className="h-10" disabled={pending}>
            {pending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
            Accéder au contenu
          </Button>
        </form>
      </div>
    </div>
  )
}
