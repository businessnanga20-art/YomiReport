import { NextResponse } from "next/server"

import { getAppContext } from "@/lib/auth"
import { EngineError, engineFetch } from "@/lib/engine"
import { EXCEL_TEMPLATES } from "@/lib/tools/catalog"

/** Téléchargement d'un modèle Excel vierge. */
export async function GET(_request: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params
  if (!(await getAppContext())) return new NextResponse("Connectez-vous pour télécharger ce modèle.", { status: 401 })
  if (!EXCEL_TEMPLATES.some((t) => t.key === key)) return new NextResponse("Ce modèle n'existe pas.", { status: 404 })
  try {
    const file = await engineFetch<ArrayBuffer>("/tools/template", { key })
    return new NextResponse(file, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="modele-${key}.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    })
  } catch (e) {
    return new NextResponse(e instanceof EngineError ? e.message : "Le modèle n'a pas pu être préparé.", { status: 503 })
  }
}
