import type { Metadata } from "next"
import Link from "next/link"
import { MailWarningIcon, UsersIcon } from "lucide-react"

import { buttonVariants } from "@/components/ui/button"
import { ROLE_LABELS, type Role, getSessionUser } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import { cn } from "@/lib/utils"
import { AcceptInvitationButton } from "./accept-button"

export const metadata: Metadata = { title: "Invitation" }

function Problem({ title, text }: { title: string; text: string }) {
  return (
    <div className="space-y-4 text-center">
      <div className="mx-auto flex size-12 items-center justify-center rounded-xl border bg-destructive/5">
        <MailWarningIcon className="size-5 text-destructive" aria-hidden />
      </div>
      <div className="space-y-1.5">
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{text}</p>
      </div>
      <Link href="/connexion" className={cn(buttonVariants({ variant: "outline" }), "h-9")}>
        Aller à la connexion
      </Link>
    </div>
  )
}

export default async function InvitationPage({ params }: PageProps<"/invitation/[token]">) {
  const { token } = await params
  const supabase = await createClient()
  const { data } = await supabase.rpc("get_invitation", { invite_token: token })
  const invitation = data?.[0]

  if (!invitation) {
    return <Problem title="Invitation introuvable" text="Ce lien d'invitation n'est pas valide. Demandez à votre administrateur de vous en envoyer un nouveau." />
  }
  if (invitation.accepted) {
    return <Problem title="Invitation déjà utilisée" text="Cette invitation a déjà été acceptée. Connectez-vous pour accéder à l'organisation." />
  }
  if (invitation.expired) {
    return <Problem title="Invitation expirée" text="Ce lien a expiré. Demandez à votre administrateur de vous inviter à nouveau." />
  }

  const user = await getSessionUser()
  const roleLabel = ROLE_LABELS[invitation.role as Role] ?? invitation.role
  const wrongAccount = user && user.email.toLowerCase() !== invitation.email.toLowerCase()
  const suite = encodeURIComponent(`/invitation/${token}`)

  return (
    <div className="space-y-6">
      <div className="mx-auto flex size-12 items-center justify-center rounded-xl border bg-primary/5">
        <UsersIcon className="size-5 text-primary" aria-hidden />
      </div>
      <div className="space-y-1.5 text-center">
        <h1 className="text-xl font-semibold tracking-tight">Vous êtes invité</h1>
        <p className="text-sm text-muted-foreground">
          Rejoignez <strong className="text-foreground">{invitation.organization_name}</strong> sur YomiReport en tant que{" "}
          <strong className="text-foreground">{roleLabel}</strong>.
        </p>
        <p className="text-xs text-muted-foreground">Invitation destinée à {invitation.email}</p>
      </div>

      {!user && (
        <div className="grid gap-2">
          <Link
            href={`/inscription?invitation=${encodeURIComponent(token)}&email=${encodeURIComponent(invitation.email)}`}
            className={cn(buttonVariants(), "h-9")}
          >
            Créer mon compte
          </Link>
          <Link href={`/connexion?suite=${suite}`} className={cn(buttonVariants({ variant: "outline" }), "h-9")}>
            J&apos;ai déjà un compte
          </Link>
        </div>
      )}

      {user && wrongAccount && (
        <p className="rounded-lg border border-destructive/25 bg-destructive/5 p-3 text-sm text-destructive">
          Vous êtes connecté avec {user.email}. Cette invitation est destinée à {invitation.email} : déconnectez-vous
          puis connectez-vous avec la bonne adresse.
        </p>
      )}

      {user && !wrongAccount && <AcceptInvitationButton token={token} />}
    </div>
  )
}
