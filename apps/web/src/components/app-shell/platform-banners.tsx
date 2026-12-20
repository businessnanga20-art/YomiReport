import Link from "next/link"
import { AlertTriangleIcon, InfoIcon, LockIcon, MegaphoneIcon } from "lucide-react"

import { daysUntil, formatDate } from "@/lib/format"
import { getPlanState } from "@/lib/limits"
import type { Role } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"
import { cn } from "@/lib/utils"

type Tone = "info" | "attention" | "critique"

function Banner({ tone, icon: Icon, children }: { tone: Tone; icon: typeof InfoIcon; children: React.ReactNode }) {
  return (
    <div
      role={tone === "critique" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2.5 border-b px-4 py-2.5 text-[13px] sm:px-6",
        tone === "info" && "border-primary/15 bg-primary/5",
        tone === "attention" && "border-severity-major/25 bg-severity-major/10",
        tone === "critique" && "border-severity-blocking/25 bg-severity-blocking/10"
      )}
    >
      <Icon
        className={cn(
          "mt-0.5 size-4 shrink-0",
          tone === "info" && "text-primary",
          tone === "attention" && "text-severity-major",
          tone === "critique" && "text-severity-blocking"
        )}
        aria-hidden
      />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

/**
 * Bandeaux de l'espace connecté : annonces de la plateforme (/admin › Réglages),
 * lecture seule (abonnement expiré ou suspendu) et échéance proche (≤ 7 jours).
 */
export async function PlatformBanners({ organizationId, role }: { organizationId: string; role: Role }) {
  const supabase = await createClient()
  const nowIso = new Date().toISOString()
  const [{ data: announcements }, state] = await Promise.all([
    supabase
      .from("announcements")
      .select("id, message, level")
      .eq("active", true)
      .lte("starts_at", nowIso)
      .or(`ends_at.is.null,ends_at.gt.${nowIso}`)
      .order("starts_at", { ascending: false })
      .limit(3),
    getPlanState(organizationId),
  ])

  const isAdmin = role === "org_admin"
  const days = daysUntil(state.periodEnd)
  const renew = isAdmin ? (
    <Link href="/abonnement" className="ml-1 font-medium text-primary underline-offset-4 hover:underline">
      Renouveler
    </Link>
  ) : (
    <span className="text-muted-foreground"> Contactez l&apos;administrateur de votre organisation.</span>
  )

  return (
    <>
      {(announcements ?? []).map((a) => (
        <Banner key={a.id} tone={a.level as Tone} icon={MegaphoneIcon}>
          {a.message}
        </Banner>
      ))}
      {state.readOnly ? (
        <Banner tone="critique" icon={LockIcon}>
          {state.status === "suspendu" ? "Abonnement suspendu" : `Abonnement expiré le ${formatDate(state.periodEnd)}`} : votre
          organisation est en lecture seule. Vos données sont conservées.
          {renew}
        </Banner>
      ) : days <= 7 ? (
        <Banner tone="attention" icon={AlertTriangleIcon}>
          {state.status === "essai" ? "Votre essai gratuit" : "Votre abonnement"}{" "}
          {days <= 1 ? "se termine dans moins d'un jour" : `se termine dans ${days} jours`} ({formatDate(state.periodEnd)}).
          {renew}
        </Banner>
      ) : null}
    </>
  )
}
