"use client"

import { Field, FormAlert } from "@/components/forms/field"
import { PasswordInput } from "@/components/forms/password-input"
import { SubmitButton } from "@/components/forms/submit-button"
import { useActionForm } from "@/lib/use-action-form"
import { newPasswordSchema } from "@/lib/validation"
import { updatePasswordAction } from "../actions"

export default function NewPasswordPage() {
  const { form, onSubmit, pending, formError } = useActionForm({
    schema: newPasswordSchema,
    defaultValues: { password: "", confirm: "" },
    action: updatePasswordAction,
  })
  const { errors } = form.formState

  return (
    <div className="space-y-6">
      <title>Nouveau mot de passe · YomiReport</title>
      <div className="space-y-1.5">
        <h1 className="text-xl font-semibold tracking-tight">Choisir un nouveau mot de passe</h1>
        <p className="text-sm text-muted-foreground">Au moins 8 caractères. Évitez un mot de passe déjà utilisé ailleurs.</p>
      </div>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormAlert message={formError} />
        <Field id="password" label="Nouveau mot de passe" error={errors.password?.message}>
          <PasswordInput id="password" autoComplete="new-password" aria-invalid={Boolean(errors.password)} {...form.register("password")} />
        </Field>
        <Field id="confirm" label="Confirmer le mot de passe" error={errors.confirm?.message}>
          <PasswordInput id="confirm" autoComplete="new-password" aria-invalid={Boolean(errors.confirm)} {...form.register("confirm")} />
        </Field>
        <SubmitButton pending={pending} className="w-full">
          Enregistrer le mot de passe
        </SubmitButton>
      </form>
    </div>
  )
}
