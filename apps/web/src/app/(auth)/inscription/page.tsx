import type { Metadata } from "next"
import Link from "next/link"

import { SignUpForm } from "./sign-up-form"

export const metadata: Metadata = { title: "Créer un compte" }

export default async function SignUpPage({ searchParams }: PageProps<"/inscription">) {
  const params = await searchParams
  const invitation = typeof params.invitation === "string" ? params.invitation : undefined
  const email = typeof params.email === "string" ? params.email : undefined

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-xl font-semibold tracking-tight">
          {invitation ? "Rejoindre votre équipe" : "Créer votre espace"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {invitation
            ? "Créez votre compte pour accepter l'invitation."
            : "Essai gratuit de 14 jours, sans carte bancaire. Votre organisation est créée en même temps."}
        </p>
      </div>
      <SignUpForm invitationToken={invitation} defaultEmail={email} />
      <p className="text-center text-sm text-muted-foreground">
        Déjà un compte ?{" "}
        <Link
          href={invitation ? `/connexion?suite=${encodeURIComponent(`/invitation/${invitation}`)}` : "/connexion"}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          Se connecter
        </Link>
      </p>
    </div>
  )
}
