import { type NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAppContext } from "@/lib/auth"
import { INVOICE_BUCKET } from "@/lib/invoices"
import { createClient } from "@/lib/supabase/server"

/**
 * Téléchargement d'une facture : administrateur de l'organisation (ou
 * super-admin). La RLS du bucket privé « invoices » vérifie aussi les droits ;
 * le lien signé ne vit que 60 secondes.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/abonnement/factures/[paymentId]">) {
  const { paymentId } = await ctx.params
  const back = new URL("/abonnement", request.nextUrl.origin)
  if (!z.string().uuid().safeParse(paymentId).success) return NextResponse.redirect(back)

  const app = await getAppContext()
  if (!app) return NextResponse.redirect(new URL("/connexion", request.nextUrl.origin))

  const supabase = await createClient()
  const { data: pay } = await supabase
    .from("payments")
    .select("organization_id, invoice_path, invoice_number")
    .eq("id", paymentId)
    .maybeSingle()
  if (!pay?.invoice_path) return NextResponse.redirect(back)

  const { data } = await supabase.storage
    .from(INVOICE_BUCKET)
    .createSignedUrl(pay.invoice_path, 60, { download: `facture-${pay.invoice_number ?? "yomireport"}.pdf` })
  if (!data?.signedUrl) return NextResponse.redirect(back)
  return NextResponse.redirect(data.signedUrl)
}
