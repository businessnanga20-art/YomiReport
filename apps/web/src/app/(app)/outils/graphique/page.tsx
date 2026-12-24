import type { Metadata } from "next"

import { ToolPage } from "@/components/tools/tool-page"
import { ChartTool } from "./chart-tool"

export const metadata: Metadata = { title: "Créateur de graphiques" }

export default function Page() {
  return (
    <ToolPage title="Créateur de graphiques" description="Collez un tableau copié depuis Excel. Tout se passe dans votre navigateur : vos données ne sont pas envoyées.">
      <ChartTool />
    </ToolPage>
  )
}
