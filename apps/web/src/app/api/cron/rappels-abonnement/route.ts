import { timingSafeEqual } from "node:crypto"
import { type NextRequest, NextResponse } from "next/server"

import { formatDate } from "@/lib/format"
import { notifyOrgAdmins } from "@/lib/invoices"
import { createAdminClient } from "@/lib/supabase/admin"
import { siteUrl } from "@/lib/supabase/env"

/**
 * Tâche planifiée (une fois par jour) :
 *  1. passe en « expiré » les abonnements échus (lecture seule, données conservées) ;
 *  2. envoie les rappels d'expiration 7 jours puis 1 jour avant l'échéance,
 *     une seule fois par échéance (table subscription_reminders).
 *
 * Sécurité : secret partagé CRON_SECRET (variable serveur), transmis dans
 * l'en-tête « Authorization: Bearer <secret> » (format des tâches planifiées
 * Vercel) ou « x-cron-secret ». Sans secret configuré, la route est fermée.
 */
function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret || secret.length < 16) return false
  const header = request.headers.get("authorization")
  const given = header?.startsWith("Bearer ") ? header.slice(7) : request.headers.get("x-cron-secret")
  if (!given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

const DAY = 24 * 60 * 60 * 1000

async function run(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ ok: false, message: "Accès refusé." }, { status: 401 })
  }

  const admin = createAdminClient()
  const { data: expired } = await admin.rpc("expire_subscriptions")

  const now = new Date()
  const horizon = new Date(now.getTime() + 7 * DAY)
  const { data: subs, error } = await admin
    .from("subscriptions")
    .select("organization_id, plan_code, status, current_period_end, organizations ( name, status )")
    .in("status", ["essai", "actif"])
    .gt("current_period_end", now.toISOString())
    .lte("current_period_end", horizon.toISOString())
  if (error) return NextResponse.json({ ok: false, message: "Lecture des abonnements impossible." }, { status: 500 })

  let sent = 0
  for (const sub of subs ?? []) {
    const remainingMs = new Date(sub.current_period_end).getTime() - now.getTime()
    const kind = remainingMs <= DAY ? "j1" : "j7"
    const org = sub.organizations as unknown as { name: string; status: string } | null
    if (org?.status === "suspendu") continue

    // Idempotence : la contrainte unique empêche un second envoi pour la même échéance.
    const { error: insertError } = await admin
      .from("subscription_reminders")
      .insert({ organization_id: sub.organization_id, period_end: sub.current_period_end, kind })
    if (insertError) continue

    const trial = sub.status === "essai"
    const when = kind === "j1" ? "demain" : `le ${formatDate(sub.current_period_end)}`
    await notifyOrgAdmins(sub.organization_id, {
      subject: trial ? `Votre essai YomiReport se termine ${when}` : `Votre abonnement YomiReport expire ${when}`,
      text: [
        "Bonjour,",
        "",
        `${trial ? "L'essai gratuit" : "L'abonnement"} de « ${org?.name ?? "votre organisation"} » se termine ${when}.`,
        "Pour continuer sans interruption, choisissez une formule et payez par Orange Money depuis la page Abonnement :",
        `${siteUrl()}/abonnement`,
        "",
        "Sans renouvellement, vos données ne sont pas supprimées : elles restent consultables en lecture seule.",
        "",
        "L'équipe YomiReport",
      ].join("\n"),
    })
    sent++
  }

  return NextResponse.json({ ok: true, expired: expired ?? 0, reminders: sent })
}

export const GET = run
export const POST = run
