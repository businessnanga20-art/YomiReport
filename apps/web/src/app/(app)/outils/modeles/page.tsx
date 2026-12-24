import type { Metadata } from "next"
import { DownloadIcon, FileSpreadsheetIcon } from "lucide-react"

import { ToolPage } from "@/components/tools/tool-page"
import { buttonVariants } from "@/components/ui/button"
import { EXCEL_TEMPLATES } from "@/lib/tools/catalog"
import { cn } from "@/lib/utils"

export const metadata: Metadata = { title: "Modèles Excel" }

export default function TemplatesPage() {
  return (
    <ToolPage title="Modèles Excel" description="Remplissez la feuille « Saisie » : les totaux et les alertes de la feuille « Synthèse » se calculent seuls. Vous pourrez ensuite importer le classeur dans un projet.">
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {EXCEL_TEMPLATES.map((t) => (
          <li key={t.key} className="flex flex-col rounded-xl border bg-card p-5 shadow-soft">
            <FileSpreadsheetIcon className="size-6 text-success" aria-hidden />
            <h2 className="mt-3 font-semibold tracking-tight">{t.title}</h2>
            <p className="mt-1 flex-1 text-sm text-muted-foreground">{t.description}</p>
            <a href={`/outils/modeles/${t.key}`} download className={cn(buttonVariants({ variant: "outline", size: "lg" }), "mt-4 w-fit")}>
              <DownloadIcon data-icon="inline-start" /> Télécharger
            </a>
          </li>
        ))}
      </ul>
    </ToolPage>
  )
}
