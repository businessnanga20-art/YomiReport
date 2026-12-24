import type { Metadata } from "next"

import { ToolPage } from "@/components/tools/tool-page"
import { FormulaTool } from "./formula-tool"

export const metadata: Metadata = { title: "Formules Excel et Google Sheets" }

export default function Page() {
  return (
    <ToolPage title="Formules Excel et Google Sheets" description="Choisissez un modèle, indiquez vos cellules et copiez la formule. Les colonnes données en exemple sont à remplacer par les vôtres.">
      <FormulaTool />
    </ToolPage>
  )
}
