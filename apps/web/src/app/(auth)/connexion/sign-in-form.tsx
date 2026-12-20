"use client"

import Link from "next/link"

import { Field, FormAlert } from "@/components/forms/field"
import { PasswordInput } from "@/components/forms/password-input"
import { SubmitButton } from "@/components/forms/submit-button"
import { Input } from "@/components/ui/input"
import { useActionForm } from "@/lib/use-action-form"
import { signInSchema } from "@/lib/validation"
import { signInAction } from "../actions"

export function SignInForm({ next, initialError }: { next?: string; initialError?: string }) {
  const { form, onSubmit, pending, formError } = useActionForm({
    schema: signInSchema,
    defaultValues: { email: "", password: "" },
    action: (values) => signInAction(values, next),
  })
  const { errors } = form.formState

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormAlert message={formError ?? initialError} />
      <Field id="email" label="Adresse e-mail" error={errors.email?.message}>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="nom@organisation.com"
          className="h-9"
          aria-invalid={Boolean(errors.email)}
          {...form.register("email")}
        />
      </Field>
      <Field
        id="password"
        label="Mot de passe"
        error={errors.password?.message}
        labelAction={
          <Link href="/mot-de-passe-oublie" className="text-xs text-primary underline-offset-4 hover:underline">
            Mot de passe oublié ?
          </Link>
        }
      >
        <PasswordInput
          id="password"
          autoComplete="current-password"
          aria-invalid={Boolean(errors.password)}
          {...form.register("password")}
        />
      </Field>
      <SubmitButton pending={pending} pendingLabel="Connexion…" className="w-full">
        Se connecter
      </SubmitButton>
    </form>
  )
}
