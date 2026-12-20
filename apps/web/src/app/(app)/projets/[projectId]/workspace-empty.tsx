import Link from "next/link"
import { Loader2Icon, UploadIcon } from "lucide-react"

import { AutoRefresh } from "@/components/jobs/auto-refresh"
import { buttonVariants } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"

/** État vide commun : aucun jeu de données prêt dans le projet. */
export function WorkspaceEmpty({ projectId, importing, what }: { projectId: string; importing: boolean; what: string }) {
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-8">
      {importing && <AutoRefresh intervalMs={4000} />}
      <EmptyState
        icon={importing ? Loader2Icon : UploadIcon}
        title={importing ? "Import en cours" : "Aucun jeu de données"}
        description={
          importing
            ? `Le fichier est en cours de lecture. ${what} s'affichera dès la fin de l'import et de l'audit.`
            : `Importez un fichier Excel ou CSV dans ce projet : ${what.toLowerCase()} s'affichera ici.`
        }
        action={
          !importing && (
            <Link href={`/projets/${projectId}`} className={buttonVariants({ variant: "default" })}>
              <UploadIcon data-icon="inline-start" />
              Importer un fichier
            </Link>
          )
        }
      />
    </div>
  )
}
