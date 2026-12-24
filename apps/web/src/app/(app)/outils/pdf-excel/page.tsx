import type { Metadata } from "next"

import { ToolPage } from "@/components/tools/tool-page"
import { PdfConverter } from "./pdf-converter"

export const metadata: Metadata = { title: "PDF vers Excel" }

export default function PdfPage() {
  return (
    <ToolPage title="PDF vers Excel" description="Les tableaux du document sont détectés, réunis d'une page à l'autre et placés dans un classeur. Le document est effacé dès la fin de la conversion.">
      <PdfConverter />
    </ToolPage>
  )
}
