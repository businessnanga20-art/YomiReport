"use client"

import { KeyRoundIcon, MailIcon, MoreHorizontalIcon, ShieldOffIcon, UserCheckIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  resendInvitationAction,
  resendSignupConfirmationAction,
  sendPasswordResetAction,
  setUserSuspendedAction,
} from "../actions"
import { useRunAction } from "../use-run-action"

export function UserActions({
  userId,
  label,
  suspended,
  confirmed,
  self,
}: {
  userId: string
  label: string
  suspended: boolean
  confirmed: boolean
  self: boolean
}) {
  const { pending, run } = useRunAction()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" disabled={pending} aria-label={`Actions pour ${label}`} />}>
        <MoreHorizontalIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {!confirmed && (
          <DropdownMenuItem onClick={() => run(() => resendSignupConfirmationAction(userId))}>
            <MailIcon />
            Renvoyer l&apos;e-mail de confirmation
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onClick={() => {
            if (window.confirm(`Envoyer un e-mail de réinitialisation du mot de passe à ${label} ?`)) {
              run(() => sendPasswordResetAction(userId))
            }
          }}
        >
          <KeyRoundIcon />
          Réinitialiser le mot de passe
        </DropdownMenuItem>
        {!self && (
          <>
            <DropdownMenuSeparator />
            {suspended ? (
              <DropdownMenuItem onClick={() => run(() => setUserSuspendedAction(userId, false))}>
                <UserCheckIcon />
                Réactiver le compte
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                variant="destructive"
                onClick={() => {
                  if (window.confirm(`Suspendre ${label} ? La personne perd immédiatement l'accès ; ses données sont conservées.`)) {
                    run(() => setUserSuspendedAction(userId, true))
                  }
                }}
              >
                <ShieldOffIcon />
                Suspendre le compte
              </DropdownMenuItem>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function ResendInvitationButton({ invitationId }: { invitationId: string }) {
  const { pending, run } = useRunAction()
  return (
    <Button variant="outline" size="sm" disabled={pending} onClick={() => run(() => resendInvitationAction(invitationId))}>
      <MailIcon data-icon="inline-start" />
      Renvoyer
    </Button>
  )
}
