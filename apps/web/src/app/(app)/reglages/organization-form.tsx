"use client"

import { toast } from "sonner"

import { Field, FormAlert } from "@/components/forms/field"
import { SubmitButton } from "@/components/forms/submit-button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { useActionForm } from "@/lib/use-action-form"
import { COUNTRIES, CURRENCIES, organizationSettingsSchema } from "@/lib/validation"
import { updateOrganizationAction } from "./actions"

type OrgValues = {
  name: string
  country: string
  defaultCurrency: string
  brandColor: string
  dataRetentionDays: number
}

export function OrganizationForm({ org }: { org: OrgValues }) {
  const { form, onSubmit, pending, formError } = useActionForm({
    schema: organizationSettingsSchema,
    defaultValues: org,
    action: updateOrganizationAction,
    onSuccess: ({ message }) => toast.success(message ?? "Enregistré."),
  })
  const { errors } = form.formState
  const color = form.watch("brandColor")

  return (
    <Card>
      <form onSubmit={onSubmit} noValidate>
        <CardHeader>
          <CardTitle>Organisation</CardTitle>
          <CardDescription>Ces informations apparaissent dans l&apos;application et sur vos rapports.</CardDescription>
        </CardHeader>
        <CardContent className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <FormAlert message={formError} />
          </div>
          <Field id="org-name" label="Nom" error={errors.name?.message} className="sm:col-span-2">
            <Input id="org-name" className="h-9" aria-invalid={Boolean(errors.name)} {...form.register("name")} />
          </Field>
          <Field id="org-country" label="Pays" error={errors.country?.message}>
            <NativeSelect id="org-country" className="[&_select]:h-9" {...form.register("country")}>
              {COUNTRIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="org-currency" label="Monnaie par défaut" error={errors.defaultCurrency?.message}>
            <NativeSelect id="org-currency" className="[&_select]:h-9" {...form.register("defaultCurrency")}>
              {CURRENCIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field
            id="org-color"
            label="Couleur de la charte"
            error={errors.brandColor?.message}
            hint="Utilisée sur les rapports PDF et les tableaux de bord partagés."
          >
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Choisir la couleur"
                value={/^#[0-9a-f]{6}$/i.test(color ?? "") ? color : "#4338ca"}
                onChange={(e) => form.setValue("brandColor", e.target.value.toUpperCase(), { shouldDirty: true, shouldValidate: true })}
                className="h-9 w-11 shrink-0 cursor-pointer rounded-lg border bg-transparent p-1"
              />
              <Input id="org-color" className="h-9 font-mono" placeholder="#4338CA" {...form.register("brandColor")} />
            </div>
          </Field>
          <Field
            id="org-retention"
            label="Conservation des fichiers bruts (jours)"
            error={errors.dataRetentionDays?.message}
            hint="Les fichiers d'origine sont supprimés automatiquement après ce délai. Les versions nettoyées restent disponibles."
          >
            <Input
              id="org-retention"
              type="number"
              min={7}
              max={3650}
              className="h-9 tabular-nums"
              aria-invalid={Boolean(errors.dataRetentionDays)}
              {...form.register("dataRetentionDays")}
            />
          </Field>
        </CardContent>
        <CardFooter className="mt-6 justify-end">
          <SubmitButton pending={pending}>Enregistrer</SubmitButton>
        </CardFooter>
      </form>
    </Card>
  )
}
