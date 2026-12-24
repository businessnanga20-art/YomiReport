import type { Metadata } from "next"

import { ToolPage } from "@/components/tools/tool-page"
import { CodeTool } from "./code-tool"

export const metadata: Metadata = { title: "SQL, regex et macros" }

export default function Page() {
  return (
    <ToolPage title="SQL, regex et macros" description="Des modèles prêts à adapter. Le code est seulement affiché : YomiReport ne l'exécute jamais.">
      <CodeTool />
    </ToolPage>
  )
}
