import { type NextRequest, NextResponse } from "next/server"

import { findActiveLink, isUnlocked } from "@/lib/share"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Téléchargement d'un rapport partagé : vérifie le lien (révocation, expiration, mot de passe)
 * puis redirige vers une adresse signée valable 60 secondes sur le compartiment privé `reports`.
 */

const NO_STORE = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" }

function text(message: string, status: number) {
  return new NextResponse(message, { status, headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" } })
}

export async function GET(req: NextRequest, ctx: RouteContext<"/partage/[token]/fichier">) {
  const { token } = await ctx.params
  const link = await findActiveLink(token)
  if (!link || link.target_type !== "report") return text("Ce lien de partage est invalide ou a expiré.", 404)
  if (!(await isUnlocked(link))) return NextResponse.redirect(new URL(`/partage/${token}`, req.url), { status: 303, headers: NO_STORE })

  const admin = createAdminClient()
  const { data: report } = await admin
    .from("reports")
    .select("name, last_file_path")
    .eq("id", link.target_id)
    .eq("organization_id", link.organization_id)
    .maybeSingle()
  if (!report) return text("Ce rapport n'existe plus.", 404)
  const path = report.last_file_path
  if (!path) return text("Le rapport n'a pas encore été généré.", 404)
  // Le fichier doit appartenir à l'organisation propriétaire du lien.
  if (path.split("/")[0] !== link.organization_id) return text("Ce rapport n'est pas disponible.", 404)

  const ext = path.includes(".") ? path.slice(path.lastIndexOf(".")) : ""
  const filename = `${(report.name || "rapport").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 120)}${ext}`
  const { data, error } = await admin.storage.from("reports").createSignedUrl(path, 60, { download: filename })
  if (error || !data?.signedUrl) return text("Le fichier du rapport est momentanément indisponible. Réessayez.", 503)
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: NO_STORE })
}
