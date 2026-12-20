import Link from "next/link"
import { CheckIcon, MessageCircleIcon } from "lucide-react"

import {
  formatPlanNumber,
  planHighlights,
  PUBLIC_PLANS,
  type PublicPlan,
} from "@/components/marketing/plans-data"
import { demoWhatsappUrl } from "@/components/marketing/site-config"
import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/** Cartes des trois formules (accueil et page Tarifs). Composant serveur, sans JavaScript client. */
export function PricingCards({
  plans = PUBLIC_PLANS,
  headingLevel = "h3",
}: {
  plans?: PublicPlan[]
  headingLevel?: "h2" | "h3"
}) {
  const Heading = headingLevel

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      {plans.map((plan) => {
        const isFree = plan.price === 0
        const highlights = planHighlights(plan)
        const ctaClass = cn(
          buttonVariants({ variant: plan.featured ? "default" : "outline" }),
          "mt-7 h-11 w-full"
        )

        return (
          <article
            key={plan.code}
            aria-labelledby={`formule-${plan.code}`}
            className={cn(
              "relative flex flex-col rounded-2xl border bg-card p-7 shadow-soft",
              plan.featured && "border-primary/40 shadow-lift ring-1 ring-primary/20 lg:-my-3 lg:py-10"
            )}
          >
            {plan.featured && (
              <span className="absolute -top-3 left-7 rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground shadow-lg shadow-primary/30">
                Recommandé
              </span>
            )}
            <Heading id={`formule-${plan.code}`} className="text-lg font-semibold">
              {plan.name}
            </Heading>
            <p className="mt-1 text-sm text-muted-foreground">{plan.tagline}</p>

            <div className="mt-6 flex min-h-12 items-baseline gap-1.5">
              {plan.price !== null ? (
                <>
                  <span className="tabular text-5xl font-semibold tracking-tight">
                    {formatPlanNumber(plan.price)}
                  </span>
                  <span className="text-muted-foreground">{plan.currency}</span>
                </>
              ) : (
                <span className="text-3xl font-semibold tracking-tight">Sur demande</span>
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {isFree
                ? `Pendant ${plan.limits.duration}, sans engagement`
                : plan.price === null
                  ? "Prix communiqué prochainement · mensuel ou annuel"
                  : "Par mois · prépayé pour 1, 3 ou 12 mois"}
            </p>

            {isFree ? (
              <Link href="/inscription" className={ctaClass}>
                Essayer gratuitement
              </Link>
            ) : (
              <a
                href={demoWhatsappUrl(
                  `Bonjour, je souhaite connaître le tarif de la formule ${plan.name} de YomiReport.`
                )}
                target="_blank"
                rel="noopener noreferrer"
                className={ctaClass}
              >
                <MessageCircleIcon data-icon="inline-start" />
                Demander le tarif
                <span className="sr-only"> (ouvre WhatsApp dans un nouvel onglet)</span>
              </a>
            )}

            <ul className="mt-7 space-y-3 border-t pt-7 text-sm">
              {highlights.map((f) => (
                <li key={f} className="flex gap-2.5">
                  <CheckIcon className="mt-0.5 size-4 shrink-0 text-brand-accent" aria-hidden />
                  {f}
                </li>
              ))}
            </ul>
          </article>
        )
      })}
    </div>
  )
}
