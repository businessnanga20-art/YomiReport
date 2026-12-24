import Link from "next/link"
import { ArrowLeftIcon } from "lucide-react"

import { PageHeader } from "@/components/app-shell/app-shell"

/** Cadre commun des outils : retour, titre et contenu. */
export function ToolPage({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-8">
      <Link href="/outils" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-4" aria-hidden /> Tous les outils
      </Link>
      <PageHeader title={title} description={description} />
      {children}
    </div>
  )
}
