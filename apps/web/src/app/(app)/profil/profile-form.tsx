"use client"

import { toast } from "sonner"

import { Field, FormAlert } from "@/components/forms/field"
import { SubmitButton } from "@/components/forms/submit-button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { useActionForm } from "@/lib/use-action-form"
import { profileSchema } from "@/lib/validation"
import { updateProfileAction } from "../reglages/actions"

export function ProfileForm({ defaults }: { defaults: { fullName: string; phone: string } }) {
  const { form, onSubmit, pending, formError } = useActionForm({
    schema: profileSchema,
    defaultValues: defaults,
    action: updateProfileAction,
    onSuccess: ({ message }) => toast.success(message ?? "Enregistré."),
  })
  const { errors } = form.formState
  return (
    <Card>
      <form onSubmit={onSubmit} noValidate>
        <CardHeader>
          <CardTitle>Informations personnelles</CardTitle>
          <CardDescription>Votre nom est visible par les membres de vos organisations.</CardDescription>
        </CardHeader>
        <CardContent className="mt-4 space-y-4">
          <FormAlert message={formError} />
          <Field id="fullName" label="Nom complet" error={errors.fullName?.message}>
            <Input id="fullName" className="h-9" autoComplete="name" {...form.register("fullName")} />
          </Field>
          <Field id="phone" label="Téléphone (facultatif)" error={errors.phone?.message}>
            <Input id="phone" className="h-9" type="tel" autoComplete="tel" placeholder="+224 6XX XX XX XX" {...form.register("phone")} />
          </Field>
        </CardContent>
        <CardFooter className="mt-6 justify-end">
          <SubmitButton pending={pending}>Enregistrer</SubmitButton>
        </CardFooter>
      </form>
    </Card>
  )
}
