import Link from "next/link"
import { BuildingIcon, CheckIcon, CrownIcon, MessageCircleIcon, RocketIcon } from "lucide-react"

import {
  currencySymbol,
  formatPlanNumber,
  planHighlights,
  PUBLIC_PLANS,
  type PublicPlan,
} from "@/components/marketing/plans-data"
import { demoWhatsappUrl } from "@/components/marketing/site-config"
import { cn } from "@/lib/utils"

const PLAN_ICONS: Record<string, typeof RocketIcon> = {
  gratuit: RocketIcon,
  pro: CrownIcon,
  equipe: BuildingIcon,
}

const GRADIENT_TEXT = "bg-linear-to-r from-indigo-300 to-fuchsia-400 bg-clip-text text-transparent"
const GRADIENT_FILL = "bg-linear-to-r from-indigo-600 to-fuchsia-700"

/**
 * Cartes des trois formules (accueil et page Tarifs). Composant serveur, sans JavaScript client.
 * Panneau volontairement sombre dans les deux thèmes : les couleurs y sont donc fixes.
 */
export function PricingCards({
  plans = PUBLIC_PLANS,
  headingLevel = "h3",
}: {
  plans?: PublicPlan[]
  headingLevel?: "h2" | "h3"
}) {
  const Heading = headingLevel

  return (
    <div className="relative isolate -mx-2 overflow-hidden rounded-4xl bg-[#090911] px-4 py-12 text-white sm:mx-0 sm:px-8 sm:py-16 lg:px-12">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(48rem_34rem_at_100%_0%,rgb(124_58_237/0.55),transparent_70%),radial-gradient(44rem_32rem_at_0%_100%,rgb(67_56_202/0.6),transparent_70%)]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-1/2 -z-10 size-[60rem] -translate-1/2 rounded-full border-[5rem] border-white/[0.025]"
      />

      <div className="mx-auto grid max-w-md gap-5 lg:max-w-none lg:grid-cols-3">
        {plans.map((plan) => {
          const isFree = plan.price === 0
          const Icon = PLAN_ICONS[plan.code] ?? RocketIcon
          const ctaClass = cn(
            "mt-8 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold text-white transition focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e0e17] focus-visible:outline-none",
            plan.featured ? cn(GRADIENT_FILL, "hover:brightness-115") : "bg-white/15 hover:bg-white/25"
          )

          return (
            <div
              key={plan.code}
              className={cn(
                "rounded-4xl p-px",
                plan.featured
                  ? "bg-linear-to-b from-fuchsia-400 to-indigo-500 shadow-[0_24px_80px_-24px_rgb(168_85_247/0.6)]"
                  : "bg-linear-to-b from-white/30 to-white/10"
              )}
            >
              <article
                aria-labelledby={`formule-${plan.code}`}
                className="flex h-full flex-col rounded-[calc(var(--radius-4xl)-1px)] bg-[#0e0e17] p-6 sm:p-8"
              >
                <div className="flex flex-col items-center text-center">
                  <span
                    className={cn(
                      "flex size-11 items-center justify-center rounded-xl",
                      plan.featured ? GRADIENT_FILL : "bg-white/15"
                    )}
                  >
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <Heading id={`formule-${plan.code}`} className="mt-5 text-xl font-semibold">
                    {plan.name}
                  </Heading>
                  <p className="mt-1 text-sm text-balance text-white/70 lg:min-h-10">{plan.tagline}</p>

                  <div className="mt-6 flex min-h-14 items-baseline justify-center gap-2">
                    {plan.price !== null ? (
                      <>
                        <span className={cn("tabular text-5xl font-semibold tracking-tight", GRADIENT_TEXT)}>
                          {formatPlanNumber(plan.price)}
                        </span>
                        <span className="text-sm text-white/70">
                          {currencySymbol(plan.currency)}
                          {!isFree && " / mois"}
                        </span>
                      </>
                    ) : (
                      <span className={cn("text-3xl leading-14 font-semibold tracking-tight whitespace-nowrap", GRADIENT_TEXT)}>
                        Sur demande
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-white/70">
                    {isFree
                      ? `Pendant ${plan.limits.duration}, sans engagement`
                      : plan.price === null
                        ? "Prix communiqué prochainement"
                        : "Prix de lancement, prépayé au mois"}
                  </p>
                </div>

                <ul className="mt-8 flex-1 space-y-3 text-sm">
                  {planHighlights(plan).map((f) => (
                    <li key={f} className="flex gap-3">
                      <span
                        className={cn(
                          "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full",
                          plan.featured ? "bg-emerald-400" : "bg-indigo-300"
                        )}
                      >
                        <CheckIcon className="size-3 text-[#0e0e17]" strokeWidth={3} aria-hidden />
                      </span>
                      {f}
                    </li>
                  ))}
                </ul>

                {isFree ? (
                  <Link href="/inscription" className={ctaClass}>
                    Essayer gratuitement
                  </Link>
                ) : (
                  <a
                    href={demoWhatsappUrl(
                      plan.price === null
                        ? `Bonjour, je souhaite connaître le tarif de la formule ${plan.name} de YomiReport.`
                        : `Bonjour, je souhaite prendre la formule ${plan.name} de YomiReport à ${formatPlanNumber(plan.price)} ${currencySymbol(plan.currency)} par mois.`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={ctaClass}
                  >
                    <MessageCircleIcon className="size-4" aria-hidden />
                    {plan.price === null ? "Demander le tarif" : `Choisir ${plan.name}`}
                    <span className="sr-only"> (ouvre WhatsApp dans un nouvel onglet)</span>
                  </a>
                )}
              </article>
            </div>
          )
        })}
      </div>

      <p className="mt-10 text-center text-sm text-white/70">
        Prépayé, sans prélèvement automatique
      </p>
    </div>
  )
}
