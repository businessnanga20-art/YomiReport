"use client"

import Link from "next/link"
import { useState } from "react"
import { MailCheckIcon } from "lucide-react"

import { Field, FormAlert } from "@/components/forms/field"
import { PasswordInput } from "@/components/forms/password-input"
import { SubmitButton } from "@/components/forms/submit-button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { useActionForm } from "@/lib/use-action-form"
import { COUNTRIES, CURRENCIES, signUpSchema } from "@/lib/validation"
import { signUpAction } from "../actions"

export function SignUpForm({
  invitationToken,
  defaultEmail,
}: {
  invitationToken?: string
  defaultEmail?: string
}) {
  const [sentTo, setSentTo] = useState<string | null>(null)
  const { form, onSubmit, pending, formError } = useActionForm({
    schema: signUpSchema,
    defaultValues: {
      fullName: "",
      email: defaultEmail ?? "",
      password: "",
      organizationName: "",
      country: "GN",
      currency: "GNF",
      invitationToken: invitationToken ?? "",
    },
    action: signUpAction,
    onSuccess: () => setSentTo(form.getValues("email")),
  })
  const { errors } = form.formState

  if (sentTo) {
    return (
      <div className="space-y-4 text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-xl border bg-primary/5">
          <MailCheckIcon className="size-5 text-primary" aria-hidden />
        </div>
        <div className="space-y-1.5">
          <h2 className="font-semibold">Vérifiez votre boîte e-mail</h2>
          <p className="text-sm text-muted-foreground">
            Nous avons envoyé un lien de confirmation à <strong className="text-foreground">{sentTo}</strong>.
            Ouvrez-le pour activer votre compte. Pensez à regarder dans les courriers indésirables.
          </p>
        </div>
        <Link href="/connexion" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
          Retour à la connexion
        </Link>
      </div>
    )
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormAlert message={formError} />
      <Field id="fullName" label="Nom complet" error={errors.fullName?.message}>
        <Input
          id="fullName"
          autoComplete="name"
          placeholder="Aïssatou Bah"
          className="h-9"
          aria-invalid={Boolean(errors.fullName)}
          {...form.register("fullName")}
        />
      </Field>
      <Field id="email" label="Adresse e-mail professionnelle" error={errors.email?.message}>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="nom@organisation.com"
          className="h-9"
          readOnly={Boolean(invitationToken && defaultEmail)}
          aria-invalid={Boolean(errors.email)}
          {...form.register("email")}
        />
      </Field>
      <Field
        id="password"
        label="Mot de passe"
        error={errors.password?.message}
        hint="Au moins 8 caractères."
      >
        <PasswordInput
          id="password"
          autoComplete="new-password"
          aria-invalid={Boolean(errors.password)}
          {...form.register("password")}
        />
      </Field>

      {!invitationToken && (
        <>
          <Field id="organizationName" label="Nom de l'organisation" error={errors.organizationName?.message}>
            <Input
              id="organizationName"
              autoComplete="organization"
              placeholder="Distribution Kaloum SARL"
              className="h-9"
              aria-invalid={Boolean(errors.organizationName)}
              {...form.register("organizationName")}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="country" label="Pays" error={errors.country?.message}>
              <NativeSelect id="country" className="[&_select]:h-9" {...form.register("country")}>
                {COUNTRIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="currency" label="Monnaie" error={errors.currency?.message}>
              <NativeSelect id="currency" className="[&_select]:h-9" {...form.register("currency")}>
                {CURRENCIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
        </>
      )}

      <SubmitButton pending={pending} pendingLabel="Création du compte…" className="w-full">
        {invitationToken ? "Créer mon compte" : "Démarrer l'essai gratuit"}
      </SubmitButton>
      <p className="text-center text-xs text-muted-foreground">
        En continuant, vous acceptez les{" "}
        <Link href="/conditions" className="underline underline-offset-2">
          conditions d&apos;utilisation
        </Link>{" "}
        et la{" "}
        <Link href="/confidentialite" className="underline underline-offset-2">
          politique de confidentialité
        </Link>
        .
      </p>
    </form>
  )
}
