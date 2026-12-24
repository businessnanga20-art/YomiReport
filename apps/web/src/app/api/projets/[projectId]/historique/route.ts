import type { NextRequest } from "next/server"

import { activityLabel, historyFilters } from "@/lib/activity"
import { formatDateTime } from "@/lib/format"
import { UUID_RE } from "@/lib/indicators"
import { createClient } from "@/lib/supabase/server"

/** Un tableur exécute une cellule qui commence par = + - @ : elle est neutralisée. */
function cell(value: string | null) {
  const text = (value ?? "").replace(/^([=+\-@\t\r])/, "'$1")
  return `"${text.replace(/"/g, '""')}"`
}

export async function GET(request: NextRequest, { params }: RouteContext<"/api/projets/[projectId]/historique">) {
  const { projectId } = await params
  if (!UUID_RE.test(projectId)) return new Response("Projet introuvable.", { status: 404 })
  const supabase = await createClient()
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) return new Response("Connectez-vous pour télécharger l'historique.", { status: 401 })
  const { since, person } = historyFilters((k) => request.nextUrl.searchParams.get(k))
  // La fonction vérifie elle-même le rôle et l'accès au projet.
  const { data, error } = await supabase.rpc("project_history", { project: projectId, since, person: person ?? undefined, max_rows: 5000 })
  if (error) return new Response("L'historique n'a pas pu être lu.", { status: 500 })
  const rows = [["Date", "Personne", "Action", "Élément"], ...data.map((e) => [formatDateTime(e.created_at), e.full_name ?? "Automatique", activityLabel(e.action), e.label])]
  return new Response("\uFEFF" + rows.map((r) => r.map(cell).join(";")).join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="historique.csv"', "Cache-Control": "no-store" },
  })
}
