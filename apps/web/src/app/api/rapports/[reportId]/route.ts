import { type NextRequest, NextResponse } from "next/server"

import { getAppContext } from "@/lib/auth"
import { parseConfig, reportFileName } from "@/lib/reports"
import { createClient } from "@/lib/supabase/server"

/**
 * Téléchargement d'un rapport généré (tous les membres, lecteurs compris).
 * Redirige vers une URL signée de courte durée ; `?fichier=` choisit une génération
 * précédente parmi l'historique du rapport.
 */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/rapports/[reportId]">) {
  const { reportId } = await params
  const ctx = await getAppContext()
  if (!ctx?.org) return NextResponse.json({ error: "Connexion requise." }, { status: 401 })
  if (!/^[0-9a-f-]{36}$/i.test(reportId)) return NextResponse.json({ error: "Rapport introuvable." }, { status: 404 })

  const supabase = await createClient()
  const { data: report } = await supabase
    .from("reports")
    .select("id, name, type, config, last_file_path, generated_at, organization_id")
    .eq("id", reportId)
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  if (!report) return NextResponse.json({ error: "Rapport introuvable." }, { status: 404 })

  const history = parseConfig(report.config).history ?? []
  const wanted = request.nextUrl.searchParams.get("fichier")
  const entry = wanted ? history.find((h) => h.path === wanted) : null
  if (wanted && !entry) return NextResponse.json({ error: "Ce fichier n'existe plus." }, { status: 404 })
  const path = entry?.path ?? report.last_file_path
  if (!path) return NextResponse.json({ error: "Ce rapport n'a pas encore été généré." }, { status: 404 })
  if (!path.startsWith(`${ctx.org.id}/${report.id}/`)) return NextResponse.json({ error: "Fichier refusé." }, { status: 403 })

  const kind = report.type === "excel" ? "excel" : report.type === "audit" ? "audit" : "pdf"
  const filename = reportFileName(report.name, kind, entry?.generated_at ?? report.generated_at)
  const { data, error } = await supabase.storage.from("reports").createSignedUrl(path, 60, { download: filename })
  if (error || !data?.signedUrl) {
    return NextResponse.json({ error: "Le fichier est introuvable. Regénérez le rapport." }, { status: 404 })
  }
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: { "Cache-Control": "no-store" } })
}
