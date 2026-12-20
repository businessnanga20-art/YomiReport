import { FormAlert } from "@/components/forms/field"

/** Messages ponctuels transmis par l'adresse (après une redirection). */
export function ProjectsNotice({ params }: { params: Record<string, string | string[] | undefined> }) {
  if (params.acces === "refuse")
    return <FormAlert message="Cette page est réservée à un autre rôle. Demandez l'accès à l'administrateur de votre organisation." />
  if (params.supprime === "1") return <FormAlert tone="success" message="Le projet a été supprimé." />
  if (params.bienvenue === "1")
    return <FormAlert tone="success" message="Bienvenue ! Vous avez rejoint l'organisation." />
  if (params.mot_de_passe === "modifie") return <FormAlert tone="success" message="Votre mot de passe a été modifié." />
  return null
}
