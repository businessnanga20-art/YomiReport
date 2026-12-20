"use client"

import { Field, FormAlert } from "@/components/forms/field"
import { SubmitButton } from "@/components/forms/submit-button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { useActionForm } from "@/lib/use-action-form"
import { COUNTRIES, CURRENCIES, organizationCreateSchema } from "@/lib/validation"
import { createOrganizationAction } from "../../actions"

export function NewOrganizationForm() {
  const { form, onSubmit, pending, formError } = useActionForm({
    schema: organizationCreateSchema,
    defaultValues: { name: "", country: "GN", currency: "GNF" },
    action: createOrganizationAction,
  })
  const { errors } = form.formState

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormAlert message={formError} />
      <Field id="name" label="Nom de l'organisation" error={errors.name?.message}>
        <Input id="name" className="h-9" placeholder="ONG Santé Plus" aria-invalid={Boolean(errors.name)} {...form.register("name")} />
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
      <SubmitButton pending={pending} pendingLabel="Création…" className="w-full">
        Créer l&apos;organisation
      </SubmitButton>
    </form>
  )
}
