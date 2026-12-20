import type { Metadata } from "next"

import { PageHeader } from "@/components/app-shell/app-shell"
import { Showcase } from "./showcase"

export const metadata: Metadata = { title: "Composants" }

export default function ComponentsPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-8 sm:px-8">
      <PageHeader
        title="Design system"
        description="Revue interne des composants de base (phase 0). Basculez le thème pour vérifier le mode sombre."
      />
      <Showcase />
    </div>
  )
}
