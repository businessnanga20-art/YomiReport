import { NextResponse } from "next/server"

import { getAppContext } from "@/lib/auth"
import { organizationExportEntries, safeName } from "@/lib/org-data"
import { createClient } from "@/lib/supabase/server"
import { zipStream } from "@/lib/zip"

export const maxDuration = 300

/**
 * Export complet des données de l'organisation courante (archive ZIP).
 * Réservé à l'administrateur de l'organisation. Lecture avec le client de
 * l'utilisateur : la RLS garantit que seules ses données sont exportées.
 */
export async function GET() {
  const ctx = await getAppContext()
  if (!ctx?.org || !ctx.role) return NextResponse.json({ error: "Connexion requise." }, { status: 401 })
  if (ctx.role !== "org_admin") {
    return NextResponse.json({ error: "L'export complet est réservé aux administrateurs de l'organisation." }, { status: 403 })
  }

  const supabase = await createClient()
  const [{ data: org }, { data: members }] = await Promise.all([
    supabase
      .from("organizations")
      .select("id, name, slug, country, default_currency, brand_color, logo_url, data_retention_days, status, created_at, updated_at")
      .eq("id", ctx.org.id)
      .maybeSingle(),
    supabase.rpc("organization_members", { org_id: ctx.org.id }),
  ])
  if (!org) return NextResponse.json({ error: "Organisation introuvable." }, { status: 404 })

  await supabase.rpc("log_activity", {
    org_id: org.id,
    action_name: "organization.exported",
    entity_name: "organizations",
    target_id: org.id,
  })

  const stream = zipStream(organizationExportEntries(supabase, org, members ?? []))
  const day = new Date().toISOString().slice(0, 10)
  const filename = `yomireport_${safeName(org.name)}_${day}.zip`
  return new NextResponse(stream, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
