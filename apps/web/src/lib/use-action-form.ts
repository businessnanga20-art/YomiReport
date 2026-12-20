"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { useState, useTransition } from "react"
import { type DefaultValues, type FieldValues, type Path, useForm } from "react-hook-form"
import type { z } from "zod"

import type { ActionResult } from "@/lib/action-result"

/**
 * Formulaire react-hook-form + zod relié à une action serveur.
 * Validation immédiate côté navigateur, revalidation côté serveur,
 * erreurs de champs renvoyées par le serveur affichées au bon endroit.
 */
export function useActionForm<TSchema extends z.ZodType<FieldValues, FieldValues>, TData = unknown>({
  schema,
  defaultValues,
  action,
  onSuccess,
}: {
  schema: TSchema
  defaultValues: DefaultValues<z.input<TSchema>>
  action: (values: z.output<TSchema>) => Promise<ActionResult<TData>>
  onSuccess?: (result: { data?: TData; message?: string }) => void
}) {
  const form = useForm<z.input<TSchema>, unknown, z.output<TSchema>>({
    resolver: zodResolver(schema as never) as never,
    defaultValues,
    mode: "onTouched",
  })
  const [pending, startTransition] = useTransition()
  const [formError, setFormError] = useState<string | null>(null)

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null)
    startTransition(async () => {
      try {
        const result = await action(values)
        if (result.ok) {
          onSuccess?.({ data: result.data, message: result.message })
          return
        }
        if (result.fieldErrors) {
          for (const [name, message] of Object.entries(result.fieldErrors)) {
            form.setError(name as Path<z.input<TSchema>>, { message })
          }
        }
        setFormError(result.error)
      } catch (error) {
        // Les redirections de Next.js sont des exceptions à laisser passer.
        if (error && typeof error === "object" && "digest" in error && String((error as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) {
          throw error
        }
        setFormError("Une erreur inattendue s'est produite. Réessayez dans un instant.")
      }
    })
  })

  return { form, onSubmit, pending, formError, setFormError }
}
