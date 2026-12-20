"use client"

import Link from "next/link"
import { useState } from "react"
import { MailCheckIcon } from "lucide-react"

import { Field, FormAlert } from "@/components/forms/field"
import { SubmitButton } from "@/components/forms/submit-button"
import { Input } from "@/components/ui/input"
import { useActionForm } from "@/lib/use-action-form"
import { forgotPasswordSchema } from "@/lib/validation"
import { forgotPasswordAction } from "../actions"

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false)
  const { form, onSubmit, pending, formError } = useActionForm({
    schema: forgotPasswordSchema,
    defaultValues: { email: "" },
    action: forgotPasswordAction,
    onSuccess: () => setSent(true),
  })
  const { errors } = form.formState

  return (
    <div className="space-y-6">
      <title>Mot de passe oublié · YomiReport</title>
      <div className="space-y-1.5">
        <h1 className="text-xl font-semibold tracking-tight">Mot de passe oublié</h1>
        <p className="text-sm text-muted-foreground">
          Indiquez votre adresse e-mail : nous vous enverrons un lien pour choisir un nouveau mot de passe.
        </p>
      </div>
      {sent ? (
        <div className="flex items-start gap-3 rounded-lg border bg-primary/5 p-4 text-sm">
          <MailCheckIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <p>
            Si un compte existe pour <strong>{form.getValues("email")}</strong>, un e-mail vient de lui être
            envoyé. Le lien est valable une heure.
          </p>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <FormAlert message={formError} />
          <Field id="email" label="Adresse e-mail" error={errors.email?.message}>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              className="h-9"
              aria-invalid={Boolean(errors.email)}
              {...form.register("email")}
            />
          </Field>
          <SubmitButton pending={pending} pendingLabel="Envoi…" className="w-full">
            Envoyer le lien
          </SubmitButton>
        </form>
      )}
      <p className="text-center text-sm">
        <Link href="/connexion" className="font-medium text-primary underline-offset-4 hover:underline">
          Retour à la connexion
        </Link>
      </p>
    </div>
  )
}
