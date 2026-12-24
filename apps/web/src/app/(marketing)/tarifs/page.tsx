import Link from "next/link"
import {
  ArrowRightIcon,
  BellRingIcon,
  CheckIcon,
  FileTextIcon,
  MessageCircleIcon,
  MinusIcon,
  SmartphoneIcon,
  TimerIcon,
} from "lucide-react"

import { WithPublicPlans } from "@/components/marketing/live-plans"
import { PageHero } from "@/components/marketing/page-hero"
import { currencySymbol, formatPlanNumber, type PublicPlan } from "@/components/marketing/plans-data"
import { PricingCards } from "@/components/marketing/pricing-cards"
import { Section, SectionHeading } from "@/components/marketing/section"
import { demoWhatsappUrl, FOUNDER_LINKS, publicPageMetadata } from "@/components/marketing/site-config"
import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export const metadata = publicPageMetadata({
  title: "Tarifs",
  description:
    "Formules YomiReport : essai gratuit de 14 jours, puis Pro ou Équipe. Paiement par Orange Money, prépayé par période, sans engagement.",
  path: "/tarifs",
})

type Row = {
  label: string
  value: (p: PublicPlan) => string | boolean
}

const COMPARISON: Row[] = [
  { label: "Durée", value: (p) => p.limits.duration },
  { label: "Utilisateurs", value: (p) => formatPlanNumber(p.limits.users) },
  { label: "Fichiers importés par mois", value: (p) => formatPlanNumber(p.limits.filesPerMonth) },
  { label: "Lignes maximum par fichier", value: (p) => formatPlanNumber(p.limits.maxRowsPerFile) },
  { label: "Questions à l'assistant par mois", value: (p) => formatPlanNumber(p.limits.aiQuestionsPerMonth) },
  { label: "Stockage", value: (p) => p.limits.storage },
  { label: "Audit exhaustif et score de qualité", value: () => true },
  { label: "Plan de correction et historique des versions", value: () => true },
  { label: "Indicateurs, tableaux de bord et rapports PDF, Excel et PowerPoint", value: () => true },
  { label: "Découvertes automatiques, alertes et récits de données", value: () => true },
  { label: "Google Sheets, bases de données, Airtable, HubSpot et données publiques", value: () => true },
  { label: "Tâches programmées, agents et contexte métier", value: () => true },
  { label: "Commentaires, notifications et projets privés", value: () => true },
  { label: "Boîte à outils : PDF vers Excel, formules, SQL, macros, graphiques, modèles", value: () => true },
  { label: "Connexion KoboToolbox", value: (p) => p.limits.kobo },
  { label: "Export du script de nettoyage Python et R", value: (p) => p.limits.scriptExport },
  { label: "Votre logo, vos couleurs et votre pied de page", value: (p) => p.limits.customLogo },
  {
    label: "Prix",
    value: (p) => (p.price === null ? "Sur demande" : `${formatPlanNumber(p.price)} ${currencySymbol(p.currency)}${p.price > 0 ? " / mois" : ""}`),
  },
]

const PAYMENT_STEPS = [
  {
    icon: SmartphoneIcon,
    title: "Paiement par Orange Money",
    text: "Choisissez votre formule, payez le montant indiqué par Orange Money, puis saisissez la référence de la transaction. Votre abonnement est activé dès la validation du paiement.",
  },
  {
    icon: TimerIcon,
    title: "Prépayé, sans prélèvement",
    text: "Les abonnements sont payés à l'avance au mois. Aucun prélèvement automatique, aucune surprise.",
  },
  {
    icon: BellRingIcon,
    title: "Rappels avant l'échéance",
    text: "Vous recevez un rappel par e-mail 7 jours puis 1 jour avant l'expiration de votre période.",
  },
  {
    icon: FileTextIcon,
    title: "Facture après chaque paiement",
    text: "Une facture PDF vous est envoyée dès que le paiement est confirmé. Les prix sont fixés en dollars ; votre espace affiche un équivalent indicatif dans votre monnaie.",
  },
]

const QUESTIONS = [
  {
    q: "Que se passe-t-il quand j'atteins une limite ?",
    a: "Vous êtes averti à 80 % de la limite mensuelle. À 100 %, les nouveaux imports ou questions sont mis en pause et nous vous proposons de changer de formule. Vos données restent intactes et consultables.",
  },
  {
    q: "Et à la fin de mon essai ou de mon abonnement ?",
    a: "Vos données ne sont jamais supprimées brutalement : votre espace passe en lecture seule pendant 30 jours, et vous êtes prévenu avant toute suppression, selon la politique de conservation de votre organisation.",
  },
  {
    q: "Puis-je changer de formule en cours de route ?",
    a: "Oui. Vous pouvez passer à une formule supérieure à tout moment depuis la page Abonnement de votre espace ; les nouvelles limites s'appliquent dès l'activation.",
  },
  {
    q: "Les prix vont-ils changer ?",
    a: "10 $ et 15 $ par mois sont des prix de lancement. Ils pourront augmenter plus tard, mais jamais sur une période que vous avez déjà payée.",
  },
]

function Cell({ value }: { value: string | boolean }) {
  if (value === true) {
    return (
      <>
        <CheckIcon className="mx-auto size-4 text-brand-accent" aria-hidden />
        <span className="sr-only">Inclus</span>
      </>
    )
  }
  if (value === false) {
    return (
      <>
        <MinusIcon className="mx-auto size-4 text-muted-foreground/60" aria-hidden />
        <span className="sr-only">Non inclus</span>
      </>
    )
  }
  return <span className="tabular">{value}</span>
}

function ComparisonTable({ plans }: { plans: PublicPlan[] }) {
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card shadow-soft">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <caption className="sr-only">Comparatif des limites et fonctionnalités par formule</caption>
        <thead>
          <tr className="border-b bg-surface-2/60">
            <th scope="col" className="px-5 py-4 text-left font-medium text-muted-foreground">
              Fonctionnalité
            </th>
            {plans.map((p) => (
              <th
                key={p.code}
                scope="col"
                className={cn("w-[18%] px-5 py-4 text-center font-semibold", p.featured && "text-primary")}
              >
                {p.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {COMPARISON.map((row) => (
            <tr key={row.label} className="border-b last:border-b-0">
              <th scope="row" className="px-5 py-3.5 text-left font-normal">
                {row.label}
              </th>
              {plans.map((p) => (
                <td key={p.code} className={cn("px-5 py-3.5 text-center", p.featured && "bg-primary/[0.03]")}>
                  <Cell value={row.value(p)} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function PricingPage() {
  const contactUrl = demoWhatsappUrl("Bonjour, j'ai une question sur les tarifs de YomiReport.")

  return (
    <>
      <PageHero
        eyebrow="Tarifs"
        title="Une formule pour chaque organisation"
        description="Commencez par 14 jours d'essai gratuit, sans carte bancaire. Passez ensuite à la formule Pro ou Équipe selon le volume de vos données et la taille de votre équipe."
      />

      <Section className="pt-16 sm:pt-20">
        <h2 className="sr-only">Les formules</h2>
        <WithPublicPlans render={(plans) => <PricingCards plans={plans} />} />
        <p className="mt-10 text-center text-sm text-muted-foreground">
          Prix de lancement, en dollars américains. Une question ?{" "}
          <a
            href={contactUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Écrivez-nous sur WhatsApp
          </a>{" "}
          ou{" "}
          <a
            href={FOUNDER_LINKS.booking}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            prenez rendez-vous
          </a>
          .
        </p>
      </Section>

      {/* COMPARATIF ------------------------------------------------- */}
      <Section className="border-t bg-card/30">
        <SectionHeading
          eyebrow="Comparatif"
          title="Le détail des formules"
          description="Toutes les formules incluent le cœur de YomiReport : l'audit, les corrections guidées, les indicateurs et les rapports."
        />
        <WithPublicPlans render={(plans) => <ComparisonTable plans={plans} />} />
      </Section>

      {/* PAIEMENT --------------------------------------------------- */}
      <Section>
        <SectionHeading
          eyebrow="Paiement"
          title="Simple, local et transparent"
          description="Pensé pour les organisations qui n'utilisent pas de carte bancaire."
        />
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {PAYMENT_STEPS.map((s) => (
            <div key={s.title} className="rounded-2xl border bg-card p-6 shadow-soft">
              <div className="flex size-10 items-center justify-center rounded-lg bg-primary/8 text-primary">
                <s.icon className="size-[18px]" aria-hidden />
              </div>
              <h3 className="mt-4 font-semibold">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.text}</p>
            </div>
          ))}
        </div>
      </Section>

      {/* QUESTIONS -------------------------------------------------- */}
      <Section className="border-t bg-card/30">
        <SectionHeading eyebrow="Questions fréquentes" title="Abonnement et limites" />
        <dl className="mx-auto grid max-w-5xl gap-x-12 gap-y-10 md:grid-cols-2">
          {QUESTIONS.map((item) => (
            <div key={item.q}>
              <dt className="font-semibold">{item.q}</dt>
              <dd className="mt-2 leading-relaxed text-muted-foreground">{item.a}</dd>
            </div>
          ))}
        </dl>
      </Section>

      {/* APPEL FINAL ------------------------------------------------ */}
      <section className="px-5 py-20 sm:px-8">
        <div className="mx-auto flex max-w-5xl flex-col items-center gap-6 rounded-3xl border bg-card px-6 py-14 text-center shadow-lift sm:px-12">
          <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance">
            Testez YomiReport sur vos propres fichiers
          </h2>
          <p className="max-w-xl text-muted-foreground">
            14 jours gratuits, toutes les fonctionnalités essentielles, sans engagement.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Link href="/inscription" className={cn(buttonVariants({ size: "lg" }), "h-12 px-5")}>
              Essayer gratuitement
              <ArrowRightIcon data-icon="inline-end" />
            </Link>
            <a
              href={contactUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-12 px-5")}
            >
              <MessageCircleIcon data-icon="inline-start" />
              Nous contacter
            </a>
          </div>
        </div>
      </section>
    </>
  )
}
