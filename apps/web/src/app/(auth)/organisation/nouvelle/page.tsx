import type { Metadata } from "next"
import Link from "next/link"

import { getAppContext } from "@/lib/auth"
import { redirect } from "next/navigation"
import { NewOrganizationForm } from "./new-organization-form"

export const metadata: Metadata = { title: "Nouvelle organisation" }

export default async function NewOrganizationPage() {
  const ctx = await getAppContext()
  if (!ctx) redirect("/connexion?erreur=session")
  const hasOrgs = ctx.orgs.length > 0

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-xl font-semibold tracking-tight">
          {hasOrgs ? "Créer une organisation" : "Créez votre organisation"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {hasOrgs
            ? "Une organisation distincte, avec ses propres projets, membres et abonnement."
            : "Votre espace de travail : vos projets, votre équipe et vos rapports. Essai gratuit de 14 jours."}
        </p>
      </div>
      <NewOrganizationForm />
      {hasOrgs ? (
        <p className="text-center text-sm">
          <Link href="/projets" className="font-medium text-primary underline-offset-4 hover:underline">
            Retour à mes projets
          </Link>
        </p>
      ) : (
        <p className="text-center text-xs text-muted-foreground">
          Vous attendez une invitation ? Ouvrez le lien reçu de votre administrateur.
        </p>
      )}
    </div>
  )
}
