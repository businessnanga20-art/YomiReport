import "server-only"

import { PDFDocument, type PDFFont, type PDFPage, StandardFonts, rgb } from "pdf-lib"

import { sendEmail } from "@/lib/email"
import { formatCurrency, formatDate } from "@/lib/format"
import { getPlatformSettingsAsServer } from "@/lib/platform-settings"
import { createAdminClient } from "@/lib/supabase/admin"
import { siteUrl } from "@/lib/supabase/env"

export const INVOICE_BUCKET = "invoices"

/** Les polices PDF standard (WinAnsi) n'acceptent pas les espaces fines ni certains signes. */
function pdfText(value: string): string {
  return value
    .replace(/[   ]/g, " ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7E -ÿ€]/g, "")
}

type InvoiceData = {
  number: string
  issuedAt: string
  issuerName: string
  issuerDetails: string | null
  customerName: string
  customerCountry: string
  planName: string
  periodMonths: number
  coveredFrom: string | null
  coveredUntil: string | null
  amount: number
  currency: string
  reference: string | null
}

const INDIGO = rgb(0.263, 0.22, 0.792)
const MUTED = rgb(0.357, 0.392, 0.459)
const TEXT = rgb(0.055, 0.071, 0.125)
const BORDER = rgb(0.89, 0.906, 0.937)

function draw(page: PDFPage, font: PDFFont, text: string, x: number, y: number, size = 10, color = TEXT) {
  page.drawText(pdfText(text), { x, y, size, font, color })
}

function drawRight(page: PDFPage, font: PDFFont, text: string, right: number, y: number, size = 10, color = TEXT) {
  const t = pdfText(text)
  page.drawText(t, { x: right - font.widthOfTextAtSize(t, size), y, size, font, color })
}

/** Facture PDF A4 sobre (pdf-lib, sans dépendance native). */
export async function buildInvoicePdf(d: InvoiceData): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(pdfText(`Facture ${d.number}`))
  doc.setAuthor(pdfText(d.issuerName))
  doc.setLanguage("fr-FR")
  const page = doc.addPage([595.28, 841.89])
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const left = 56
  const right = 539
  let y = 780

  // En-tête
  page.drawRectangle({ x: left, y: y - 4, width: 18, height: 18, color: INDIGO })
  draw(page, bold, d.issuerName, left + 26, y, 14)
  drawRight(page, bold, "FACTURE", right, y, 18, INDIGO)
  y -= 22
  if (d.issuerDetails) {
    for (const line of d.issuerDetails.split(/\r?\n/).slice(0, 5)) {
      draw(page, regular, line, left, y, 9, MUTED)
      y -= 12
    }
  }
  drawRight(page, regular, `N° ${d.number}`, right, 758, 10, MUTED)
  drawRight(page, regular, `Date : ${formatDate(d.issuedAt)}`, right, 744, 10, MUTED)

  // Client
  y = Math.min(y, 700) - 20
  draw(page, bold, "Facturé à", left, y, 9, MUTED)
  y -= 16
  draw(page, bold, d.customerName, left, y, 12)
  y -= 14
  draw(page, regular, `Pays : ${d.customerCountry}`, left, y, 10, MUTED)

  // Tableau
  y -= 40
  page.drawRectangle({ x: left, y: y - 8, width: right - left, height: 24, color: rgb(0.945, 0.953, 0.973) })
  draw(page, bold, "Désignation", left + 10, y, 10)
  drawRight(page, bold, "Montant", right - 10, y, 10)
  y -= 30
  draw(page, regular, `Abonnement YomiReport — formule ${d.planName}`, left + 10, y, 10)
  drawRight(page, regular, formatCurrency(d.amount, d.currency), right - 10, y, 10)
  y -= 14
  const period =
    d.coveredFrom && d.coveredUntil
      ? `Durée : ${d.periodMonths} mois, du ${formatDate(d.coveredFrom)} au ${formatDate(d.coveredUntil)}`
      : `Durée : ${d.periodMonths} mois`
  draw(page, regular, period, left + 10, y, 9, MUTED)
  y -= 18
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.8, color: BORDER })
  y -= 22
  draw(page, bold, "Total payé", left + 10, y, 11)
  drawRight(page, bold, formatCurrency(d.amount, d.currency), right - 10, y, 12, INDIGO)

  // Paiement
  y -= 46
  draw(page, bold, "Paiement", left, y, 9, MUTED)
  y -= 15
  draw(page, regular, `Orange Money${d.reference ? ` — référence ${d.reference}` : ""}`, left, y, 10)
  y -= 14
  draw(page, regular, "Statut : payé (validé)", left, y, 10)

  // Pied de page
  page.drawLine({ start: { x: left, y: 80 }, end: { x: right, y: 80 }, thickness: 0.5, color: BORDER })
  draw(page, regular, "Merci pour votre confiance.", left, 62, 9, MUTED)
  drawRight(page, regular, `${d.issuerName} · ${d.number}`, right, 62, 9, MUTED)

  return doc.save()
}

/**
 * Génère la facture d'un paiement confirmé, la range dans le bucket privé
 * « invoices » ({organization_id}/{payment_id}.pdf) et prévient les
 * administrateurs de l'organisation. Idempotent : une facture existante est conservée.
 */
export async function issueInvoice(paymentId: string): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const admin = createAdminClient()
  const { data: pay } = await admin
    .from("payments")
    .select(
      "id, organization_id, plan_code, period_months, amount, currency, provider_reference, status, invoice_number, invoice_path, covered_from, covered_until, validated_at"
    )
    .eq("id", paymentId)
    .maybeSingle()
  if (!pay) return { ok: false, error: "Paiement introuvable." }
  if (pay.status !== "confirme" || !pay.invoice_number) return { ok: false, error: "Le paiement n'est pas confirmé." }
  if (pay.invoice_path) return { ok: true, path: pay.invoice_path }

  const [{ data: org }, { data: plan }, settings] = await Promise.all([
    admin.from("organizations").select("name, country").eq("id", pay.organization_id).maybeSingle(),
    admin.from("plans").select("name").eq("code", pay.plan_code).maybeSingle(),
    getPlatformSettingsAsServer(),
  ])

  const bytes = await buildInvoicePdf({
    number: pay.invoice_number,
    issuedAt: pay.validated_at ?? new Date().toISOString(),
    issuerName: settings.invoiceIssuerName,
    issuerDetails: settings.invoiceIssuerDetails,
    customerName: org?.name ?? "Organisation",
    customerCountry: org?.country ?? "",
    planName: plan?.name ?? pay.plan_code,
    periodMonths: pay.period_months,
    coveredFrom: pay.covered_from,
    coveredUntil: pay.covered_until,
    amount: Number(pay.amount),
    currency: pay.currency,
    reference: pay.provider_reference,
  })

  const path = `${pay.organization_id}/${pay.id}.pdf`
  const { error: uploadError } = await admin.storage
    .from(INVOICE_BUCKET)
    .upload(path, bytes, { contentType: "application/pdf", upsert: true })
  if (uploadError) return { ok: false, error: "La facture n'a pas pu être enregistrée." }

  await admin.from("payments").update({ invoice_path: path }).eq("id", pay.id)

  await notifyOrgAdmins(pay.organization_id, {
    subject: `Votre facture YomiReport ${pay.invoice_number}`,
    text: [
      "Bonjour,",
      "",
      `Votre paiement Orange Money de ${formatCurrency(Number(pay.amount), pay.currency)} a été validé.`,
      `Votre formule ${plan?.name ?? pay.plan_code} est active${pay.covered_until ? ` jusqu'au ${formatDate(pay.covered_until)}` : ""}.`,
      "",
      `Téléchargez votre facture ${pay.invoice_number} depuis la page Abonnement : ${siteUrl()}/abonnement`,
      "",
      "Merci pour votre confiance,",
      "L'équipe YomiReport",
    ].join("\n"),
  })

  return { ok: true, path }
}

/** Adresses des administrateurs d'une organisation (lecture serveur). */
export async function orgAdminEmails(organizationId: string): Promise<string[]> {
  const admin = createAdminClient()
  const { data: members } = await admin
    .from("memberships")
    .select("user_id")
    .eq("organization_id", organizationId)
    .eq("role", "org_admin")
  const emails: string[] = []
  for (const m of members ?? []) {
    const { data } = await admin.auth.admin.getUserById(m.user_id)
    if (data.user?.email) emails.push(data.user.email)
  }
  return emails
}

export async function notifyOrgAdmins(organizationId: string, message: { subject: string; text: string }) {
  const to = await orgAdminEmails(organizationId)
  if (to.length) await sendEmail({ to, ...message })
}
