import type { Metadata } from "next"
import Link from "next/link"

import { SignInForm } from "./sign-in-form"

export const metadata: Metadata = { title: "Connexion" }

const MESSAGES: Record<string, string> = {
  lien: "Ce lien n'est plus valide (déjà utilisé ou expiré). Connectez-vous ou demandez un nouveau lien.",
  session: "Votre session est terminée. Reconnectez-vous ; si votre compte a été suspendu, contactez l'administrateur de votre organisation.",
  suspendu: "Votre compte est suspendu. Contactez l'administrateur de votre organisation.",
}

export default async function SignInPage({ searchParams }: PageProps<"/connexion">) {
  const params = await searchParams
  const next = typeof params.suite === "string" ? params.suite : undefined
  const errorKey = typeof params.erreur === "string" ? params.erreur : undefined

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-xl font-semibold tracking-tight">Connexion</h1>
        <p className="text-sm text-muted-foreground">Heureux de vous revoir. Connectez-vous à votre espace.</p>
      </div>
      <SignInForm next={next} initialError={errorKey ? MESSAGES[errorKey] : undefined} />
      <p className="text-center text-sm text-muted-foreground">
        Pas encore de compte ?{" "}
        <Link href="/inscription" className="font-medium text-primary underline-offset-4 hover:underline">
          Essai gratuit de 14 jours
        </Link>
      </p>
    </div>
  )
}
