import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRightIcon } from "lucide-react"

import { Section } from "@/components/marketing/section"
import { publicPageMetadata } from "@/components/marketing/site-config"
import { ConnectorMark } from "@/components/sources/connector-mark"
import { buttonVariants } from "@/components/ui/button"
import { CONNECTORS, CONNECTOR_CATEGORIES } from "@/lib/connections"
import { cn } from "@/lib/utils"

export const metadata: Metadata = publicPageMetadata({
  title: "Connecteurs",
  description: "Reliez Google, Microsoft, Salesforce, Stripe, vos bases de données et vos fichiers à YomiReport.",
  path: "/connecteurs",
})

export default function ConnectorsPage() {
  return (
    <Section>
      <h1 className="max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">Reliez toutes vos sources de données</h1>
      <p className="mt-5 max-w-2xl text-lg leading-relaxed text-pretty text-muted-foreground">
        Vous créez l&apos;accès dans votre propre compte et gardez la main dessus. YomiReport chiffre vos identifiants, lit ce que vous choisissez, et n&apos;écrit que si vous programmez un envoi vers Slack ou vers une base.
      </p>
      <Link href="/inscription" className={cn(buttonVariants(), "mt-8 h-11 px-5")}>
        Essayer gratuitement
        <ArrowRightIcon data-icon="inline-end" />
      </Link>
      <div className="mt-16 space-y-12">
        {CONNECTOR_CATEGORIES.map((category) => (
          <section key={category} aria-label={category}>
            <h2 className="text-xl font-semibold tracking-tight">{category}</h2>
            <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {CONNECTORS.filter((c) => c.category === category).map((c) => (
                <li key={c.id} className="flex items-start gap-4 rounded-xl border bg-card p-5 shadow-soft">
                  <ConnectorMark connector={c} />
                  <div className="min-w-0">
                    <h3 className="font-semibold">{c.label}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{c.description}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="mt-12 text-sm text-muted-foreground">Les noms cités sont des marques de leurs propriétaires, sans lien de partenariat avec YomiReport.</p>
    </Section>
  )
}
