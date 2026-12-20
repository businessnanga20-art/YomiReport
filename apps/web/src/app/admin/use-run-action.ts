"use client"

import { useTransition } from "react"
import { toast } from "sonner"

import type { ActionResult } from "@/lib/action-result"

/** Lance une action serveur et affiche le résultat (toast en français). */
export function useRunAction() {
  const [pending, startTransition] = useTransition()
  const run = (fn: () => Promise<ActionResult<unknown>>, onSuccess?: () => void) =>
    startTransition(async () => {
      try {
        const r = await fn()
        if (r.ok) {
          toast.success(r.message ?? "C'est fait.")
          onSuccess?.()
        } else toast.error(r.error)
      } catch (error) {
        if (error && typeof error === "object" && "digest" in error && String((error as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) {
          throw error
        }
        toast.error("Une erreur inattendue s'est produite. Réessayez dans un instant.")
      }
    })
  return { pending, run }
}
