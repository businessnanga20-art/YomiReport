"use client"

import { useState, useTransition } from "react"
import { Loader2Icon } from "lucide-react"

import { FormAlert } from "@/components/forms/field"
import { Button } from "@/components/ui/button"
import { acceptInvitationAction } from "../../actions"

export function AcceptInvitationButton({ token }: { token: string }) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  return (
    <div className="space-y-3">
      <FormAlert message={error} />
      <Button
        className="h-9 w-full"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await acceptInvitationAction(token)
            if (result && !result.ok) setError(result.error)
          })
        }
      >
        {pending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
        Accepter l&apos;invitation
      </Button>
    </div>
  )
}
