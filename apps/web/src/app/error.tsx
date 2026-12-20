"use client"

import { useEffect } from "react"
import { TriangleAlertIcon } from "lucide-react"

import { Button } from "@/components/ui/button"

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <main className="flex min-h-[60vh] flex-1 flex-col items-center justify-center px-6 text-center">
      <div className="mb-5 flex size-12 items-center justify-center rounded-xl border border-severity-blocking/30 bg-severity-blocking/10">
        <TriangleAlertIcon className="size-5 text-severity-blocking" aria-hidden />
      </div>
      <h1 className="text-2xl font-semibold tracking-tight">Une erreur inattendue est survenue</h1>
      <p className="mt-2 max-w-md text-muted-foreground">
        Rien n&apos;a été perdu. Réessayez ; si le problème persiste, contactez le support en
        indiquant le code ci-dessous.
      </p>
      {error.digest && (
        <code className="mt-4 rounded-md bg-muted px-2 py-1 font-mono text-xs">{error.digest}</code>
      )}
      <Button className="mt-6 h-10 px-4" onClick={reset}>
        Réessayer
      </Button>
    </main>
  )
}
