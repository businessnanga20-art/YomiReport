import type { Metadata } from "next"
import Link from "next/link"
import {
  ArrowRightIcon,
  CheckIcon,
  ClockIcon,
  DatabaseIcon,
  EyeOffIcon,
  FactoryIcon,
  FileSpreadsheetIcon,
  GraduationCapIcon,
  HeartHandshakeIcon,
  HistoryIcon,
  LandmarkIcon,
  LockIcon,
  MegaphoneIcon,
  MessageCircleIcon,
  PackageIcon,
  ServerIcon,
  ShieldCheckIcon,
  ShoppingCartIcon,
  StethoscopeIcon,
  UploadIcon,
  UsersIcon,
  WandSparklesIcon,
  XIcon,
} from "lucide-react"

import { AgentsShowcase } from "@/components/marketing/agents-showcase"
import { BeforeAfter } from "@/components/marketing/before-after"
import { ConnectorGrid } from "@/components/marketing/connector-grid"
import { HeroAuditDemo } from "@/components/marketing/hero-audit-demo"
import { Pillars } from "@/components/marketing/pillars"
import { WithPublicPlans } from "@/components/marketing/live-plans"
import { PricingCards } from "@/components/marketing/pricing-cards"
import { Section, SectionHeading } from "@/components/marketing/section"
import { demoWhatsappUrl, publicPageMetadata } from "@/components/marketing/site-config"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { buttonVariants } from "@/components/ui/button"
import { CONNECTORS } from "@/lib/connections"
import { cn } from "@/lib/utils"

const HOME_DESCRIPTION =
  "Déposez vos données. Recevez un fichier propre, vos indicateurs et votre rapport, en quelques minutes. Audit exhaustif, corrections guidées, tableaux de bord et rapports PDF, Excel et PowerPoint. Hébergé en Europe."

export const metadata: Metadata = {
  ...publicPageMetadata({
    title: "Des données brutes au rapport, en quelques minutes",
    description: HOME_DESCRIPTION,
    path: "/",
  }),
  // Titre complet sans le suffixe du modèle (déjà porté par le nom du produit).
  title: { absolute: "YomiReport — Des données brutes au rapport, en quelques minutes" },
}

/* ------------------------------------------------------------------ */
/* Données de la page                                                  */
/* ------------------------------------------------------------------ */

const DOMAINS = [
  { icon: ShoppingCartIcon, name: "Ventes et commercial", kpis: "CA, panier moyen, top produits" },
  { icon: UsersIcon, name: "Ressources humaines", kpis: "Effectifs, rotation, masse salariale" },
  { icon: LandmarkIcon, name: "Finance et comptabilité", kpis: "Budget vs réalisé, marge, solde" },
  { icon: PackageIcon, name: "Stocks et logistique", kpis: "Ruptures, rotation, valeur du stock" },
  { icon: MegaphoneIcon, name: "Clients et marketing", kpis: "Récence, fréquence, montant" },
  { icon: HeartHandshakeIcon, name: "Suivi-évaluation (ONG)", kpis: "Cible vs réalisé, désagrégations" },
  { icon: StethoscopeIcon, name: "Santé", kpis: "Consultations, couverture vaccinale" },
  { icon: GraduationCapIcon, name: "Éducation", kpis: "Réussite, abandon, présence" },
  { icon: FactoryIcon, name: "Production", kpis: "Volumes, rendement, rebut" },
]

const FAQ = [
  {
    q: "Quels fichiers puis-je importer ?",
    a: "Des fichiers Excel (.xlsx, .xls), CSV, TSV ou texte délimité, jusqu'à 50 Mo. L'encodage, le séparateur et la ligne d'en-tête sont détectés automatiquement. Vous pouvez aussi connecter une feuille Google Sheets partagée par lien. Les formules Pro et Équipe se connectent aussi directement à KoboToolbox.",
  },
  {
    q: "YomiReport modifie-t-il mes données sans me demander ?",
    a: "Jamais. Chaque correction vous est proposée avec un aperçu avant / après et le nombre de lignes concernées. Vous appliquez, modifiez ou ignorez. Chaque étape crée une nouvelle version : vous pouvez annuler ou restaurer n'importe quelle version.",
  },
  {
    q: "L'intelligence artificielle voit-elle mes données ?",
    a: "Elle ne reçoit jamais vos lignes brutes ni vos données personnelles. Seulement la structure du fichier (noms et types de colonnes), des statistiques agrégées et des exemples masqués. Les calculs sont faits par notre moteur, pas par l'IA.",
  },
  {
    q: "Où sont hébergées mes données ?",
    a: "En Europe, conformément au RGPD. Chaque organisation est strictement isolée : aucun autre client, ni même l'administrateur de la plateforme, ne peut consulter le contenu de vos fichiers.",
  },
  {
    q: "Puis-je reproduire le nettoyage en dehors de YomiReport ?",
    a: "Oui. Avec les formules Pro et Équipe, la recette de nettoyage s'exporte en script Python (pandas) et R (tidyverse), commenté en français, qui reproduit exactement le résultat à partir du fichier brut.",
  },
  {
    q: "Comment payer mon abonnement ?",
    a: "Par Orange Money. Les abonnements sont prépayés au mois, sans prélèvement automatique. Une facture PDF vous est envoyée après chaque paiement, et un rappel vous prévient avant l'expiration.",
  },
  {
    q: "Que se passe-t-il à la fin de mon abonnement ?",
    a: "Vos données ne sont jamais supprimées brutalement : votre espace passe en lecture seule pendant 30 jours, et vous êtes prévenu avant toute suppression.",
  },
]

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function HomePage() {
  const demoUrl = demoWhatsappUrl()

  return (
    <>
      {/* HÉRO ------------------------------------------------------- */}
      <section className="relative overflow-hidden">
        <div className="bg-grid mask-radial absolute inset-0 -z-10" aria-hidden />
        <div className="mx-auto grid max-w-7xl items-center gap-14 px-5 pt-14 pb-20 sm:px-8 sm:pt-20 lg:pt-24 lg:pb-28 xl:grid-cols-[1fr_1.05fr] xl:gap-12">
          <div className="animate-fade-up min-w-0 xl:max-w-none max-w-3xl">
            <Link
              href="#fonctionnalites"
              className="group inline-flex items-center gap-2 rounded-full border bg-card/70 py-1 pr-3 pl-1 text-xs font-medium shadow-soft backdrop-blur transition-colors hover:bg-card"
            >
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-primary">Nouveau</span>
              Audit, nettoyage, indicateurs et rapports
              <ArrowRightIcon className="size-3 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </Link>

            <h1 className="mt-6 text-[2.6rem] leading-[1.05] font-semibold tracking-[-0.035em] text-balance sm:text-6xl lg:text-[4.1rem]">
              Déposez vos données.{" "}
              <span className="text-gradient">Recevez votre rapport.</span>
            </h1>

            <p className="mt-6 max-w-xl text-lg leading-relaxed text-pretty text-muted-foreground">
              YomiReport audite votre fichier de A à Z, vous guide pour le corriger, puis livre un
              fichier propre, vos indicateurs et un rapport professionnel —{" "}
              <span className="font-medium text-foreground">en quelques minutes</span>.
            </p>

            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Link
                href="/inscription"
                className={cn(buttonVariants({ size: "lg" }), "h-12 px-5 text-[15px] shadow-lg shadow-primary/20")}
              >
                Essayer gratuitement
                <ArrowRightIcon data-icon="inline-end" />
              </Link>
              <a
                href={demoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-12 px-5 text-[15px]")}
              >
                <MessageCircleIcon data-icon="inline-start" />
                Demander une démo
              </a>
            </div>

            <ul className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
              {["14 jours gratuits", "Sans carte bancaire", "Données hébergées en Europe"].map((t) => (
                <li key={t} className="inline-flex items-center gap-1.5">
                  <CheckIcon className="size-4 text-brand-accent" />
                  {t}
                </li>
              ))}
            </ul>
          </div>

          <div className="animate-fade-up mx-auto w-full max-w-3xl min-w-0 [animation-delay:150ms] xl:max-w-none">
            <HeroAuditDemo />
          </div>
        </div>

        {/* Formats acceptés */}
        <div className="border-y bg-card/40">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-10 gap-y-3 px-5 py-5 text-sm text-muted-foreground sm:px-8">
            <span className="text-xs font-medium tracking-wider uppercase">Importez depuis</span>
            {["Excel .xlsx / .xls", "CSV et TSV", "Texte délimité", "KoboToolbox", "Google Sheets"].map((f) => (
              <span key={f} className="inline-flex items-center gap-2 font-medium text-foreground/80">
                <FileSpreadsheetIcon className="size-4 text-brand-accent" />
                {f}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* PROBLÈME --------------------------------------------------- */}
      <Section>
        <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-20">
          <div>
            <p className="mb-3 font-mono text-xs font-medium tracking-wider text-primary uppercase">
              Le problème
            </p>
            <p className="text-gradient tabular text-7xl font-semibold tracking-tighter sm:text-8xl">
              <span className="sr-only">Jusqu&apos;à </span>
              <span aria-hidden className="mr-3 align-middle text-2xl tracking-tight sm:text-3xl">
                jusqu&apos;à
              </span>
              80 %
            </p>
            <h2 className="mt-4 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
              du temps d&apos;un analyste passe à préparer et nettoyer les données.
            </h2>
            <p className="mt-5 max-w-lg text-lg leading-relaxed text-muted-foreground">
              Dates dans trois formats, montants saisis en texte, doublons, villes écrites de cinq
              façons… Chaque anomalie oubliée fausse un chiffre clé — et la décision qui en dépend.
            </p>
            <p className="mt-3 text-xs text-muted-foreground">
              Estimation couramment citée dans le métier de l&apos;analyse de données.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border bg-card p-6 shadow-soft">
              <p className="text-sm font-semibold text-muted-foreground">Sans YomiReport</p>
              <ul className="mt-4 space-y-3 text-sm">
                {[
                  "Des jours de nettoyage manuel dans Excel",
                  "Des erreurs invisibles dans les totaux",
                  "Aucune trace de ce qui a été modifié",
                  "Un rapport refait à la main chaque mois",
                ].map((t) => (
                  <li key={t} className="flex gap-2.5">
                    <XIcon className="mt-0.5 size-4 shrink-0 text-severity-blocking" />
                    <span className="text-muted-foreground">{t}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-2xl border border-primary/25 bg-card p-6 shadow-lift ring-1 ring-primary/10">
              <p className="text-sm font-semibold text-primary">Avec YomiReport</p>
              <ul className="mt-4 space-y-3 text-sm">
                {[
                  "Toutes les anomalies détectées automatiquement",
                  "Un score de qualité sur 100, expliqué",
                  "Chaque correction tracée et annulable",
                  "Le rapport regénéré en un clic",
                ].map((t) => (
                  <li key={t} className="flex gap-2.5">
                    <CheckIcon className="mt-0.5 size-4 shrink-0 text-success" />
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </Section>

      {/* PILIERS ---------------------------------------------------- */}
      <Section id="fonctionnalites" className="border-t bg-card/30">
        <SectionHeading
          eyebrow="Les 5 piliers"
          title="De la donnée brute à la décision, sur une seule plateforme"
          description="Chaque étape est pensée pour que le résultat soit juste, compréhensible et reproductible."
        />
        <Pillars />
      </Section>

      {/* CONNECTEURS ------------------------------------------------ */}
      <Section id="connecteurs">
        <SectionHeading
          eyebrow="Connecteurs"
          title="Vos outils restent en place, vos analyses se rejoignent ici"
          description={`${CONNECTORS.length} services à relier avec vos propres identifiants, chiffrés. Une tâche programmée peut ensuite actualiser vos données.`}
        />
        <ConnectorGrid />
        <div className="mt-10 text-center">
          <Link href="/connecteurs" className={cn(buttonVariants({ variant: "outline" }), "h-10 px-4")}>
            Voir tous les connecteurs
            <ArrowRightIcon data-icon="inline-end" />
          </Link>
        </div>
      </Section>

      {/* AGENTS ----------------------------------------------------- */}
      <Section id="agents" className="border-t bg-card/30">
        <SectionHeading
          eyebrow="Agents"
          title="Un analyste réglé sur votre façon de travailler"
          description="Écrivez une fois vos consignes, votre vocabulaire et vos vérifications. L'agent les applique à chaque question et à chaque tâche programmée."
        />
        <AgentsShowcase />
      </Section>

      {/* AVANT / APRÈS ---------------------------------------------- */}
      <Section>
        <SectionHeading
          eyebrow="Démonstration"
          title="Voyez la différence, cellule par cellule"
          description="Un exemple représentatif de ce que YomiReport détecte et corrige. Appliquez le plan pour voir le résultat."
        />
        <BeforeAfter />
      </Section>

      {/* COMMENT ÇA MARCHE ------------------------------------------ */}
      <Section className="border-t bg-card/30">
        <SectionHeading eyebrow="Comment ça marche" title="Trois étapes, quelques minutes" />
        <ol className="relative grid gap-6 md:grid-cols-3">
          <div
            className="absolute top-7 right-[16%] left-[16%] hidden h-px bg-gradient-to-r from-transparent via-border to-transparent md:block"
            aria-hidden
          />
          {[
            {
              icon: UploadIcon,
              title: "Déposez",
              text: "Glissez votre fichier Excel ou CSV, ou connectez KoboToolbox ou Google Sheets. L'audit démarre automatiquement.",
            },
            {
              icon: WandSparklesIcon,
              title: "Validez",
              text: "Parcourez les anomalies et appliquez le plan de correction. Les corrections sûres se valident en un clic.",
            },
            {
              icon: FileSpreadsheetIcon,
              title: "Recevez",
              text: "Téléchargez le fichier propre, vos tableaux de bord et votre rapport PDF, Excel ou PowerPoint.",
            },
          ].map((s, i) => (
            <li key={s.title} className="relative flex flex-col items-center text-center">
              <div className="relative flex size-14 items-center justify-center rounded-2xl border bg-card shadow-soft">
                <s.icon className="size-6 text-primary" />
                <span className="absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground">
                  {i + 1}
                </span>
              </div>
              <h3 className="mt-5 text-lg font-semibold">{s.title}</h3>
              <p className="mt-2 max-w-xs text-sm leading-relaxed text-muted-foreground">{s.text}</p>
            </li>
          ))}
        </ol>
      </Section>

      {/* DOMAINES --------------------------------------------------- */}
      <Section id="domaines">
        <SectionHeading
          eyebrow="Domaines couverts"
          title="Vos données, quel que soit votre métier"
          description="YomiReport reconnaît le rôle de chaque colonne et propose les indicateurs propres à votre domaine."
        />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {DOMAINS.map((d) => (
            <div
              key={d.name}
              className="group flex items-start gap-4 rounded-xl border bg-card p-5 shadow-soft transition-colors hover:border-primary/30"
            >
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/8 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                <d.icon className="size-[18px]" />
              </div>
              <div>
                <p className="font-semibold">{d.name}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{d.kpis}</p>
              </div>
            </div>
          ))}
        </div>
      </Section>

      {/* SÉCURITÉ --------------------------------------------------- */}
      <Section id="securite" className="relative overflow-hidden border-t bg-[#0a0d14] text-[#e6e9f2]">
        <div
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{
            background:
              "radial-gradient(50% 60% at 80% 0%, rgb(99 102 241 / 0.25), transparent), radial-gradient(40% 50% at 0% 100%, rgb(45 212 191 / 0.15), transparent)",
          }}
          aria-hidden
        />
        <div className="relative grid gap-14 lg:grid-cols-[1fr_1.1fr] lg:gap-20">
          <div>
            <p className="mb-3 font-mono text-xs font-medium tracking-wider text-[#2dd4bf] uppercase">
              Sécurité et confidentialité
            </p>
            <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
              Vos données restent les vôtres.
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-[#8c96aa]">
              La confidentialité n&apos;est pas une option : elle est inscrite dans l&apos;architecture
              même de la plateforme.
            </p>
            <div className="mt-10 grid gap-6 sm:grid-cols-2">
              {[
                { icon: ServerIcon, title: "Hébergement en Europe", text: "Conforme au RGPD, avec alertes sur les données sensibles." },
                { icon: LockIcon, title: "Isolation totale", text: "Chaque organisation ne voit que ses propres données. Testé automatiquement." },
                { icon: HistoryIcon, title: "Tout est traçable", text: "Qui a modifié quoi, quand, et sur combien de lignes. Tout est annulable." },
                { icon: ShieldCheckIcon, title: "Accès par rôle", text: "Administrateur, analyste ou lecteur : chacun a exactement les droits nécessaires." },
              ].map((f) => (
                <div key={f.title}>
                  <f.icon className="size-5 text-[#818cf8]" />
                  <p className="mt-3 font-semibold">{f.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-[#8c96aa]">{f.text}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Schéma : ce que voit l'IA */}
          <div className="self-center rounded-2xl border border-white/10 bg-white/[0.03] p-6 backdrop-blur sm:p-8">
            <div className="flex items-center gap-2.5">
              <EyeOffIcon className="size-5 text-[#2dd4bf]" />
              <p className="font-semibold">Ce que l&apos;IA reçoit — et ce qu&apos;elle ne reçoit jamais</p>
            </div>
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-[#34d399]/25 bg-[#34d399]/[0.06] p-4">
                <p className="text-xs font-medium tracking-wider text-[#34d399] uppercase">Transmis</p>
                <ul className="mt-3 space-y-2 text-sm">
                  {["Noms et types des colonnes", "Statistiques agrégées", "Exemples masqués", "Votre question"].map((t) => (
                    <li key={t} className="flex gap-2">
                      <CheckIcon className="mt-0.5 size-4 shrink-0 text-[#34d399]" />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border border-[#f87171]/25 bg-[#f87171]/[0.06] p-4">
                <p className="text-xs font-medium tracking-wider text-[#f87171] uppercase">Jamais transmis</p>
                <ul className="mt-3 space-y-2 text-sm">
                  {["Vos lignes de données", "Noms et prénoms", "Téléphones, e-mails", "Données de santé"].map((t) => (
                    <li key={t} className="flex gap-2">
                      <XIcon className="mt-0.5 size-4 shrink-0 text-[#f87171]" />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="mt-5 flex items-start gap-3 rounded-xl border border-white/10 bg-black/20 p-4">
              <DatabaseIcon className="mt-0.5 size-4 shrink-0 text-[#818cf8]" />
              <p className="text-sm leading-relaxed text-[#8c96aa]">
                L&apos;IA propose un <span className="text-[#e6e9f2]">plan structuré</span>. Les calculs
                sont exécutés par notre moteur, avec des opérations connues et vérifiées — jamais par
                du code généré.
              </p>
            </div>
            <Link
              href="/securite"
              className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-[#a5b4fc] underline-offset-4 hover:underline"
            >
              Tout savoir sur la sécurité
              <ArrowRightIcon className="size-4" aria-hidden />
            </Link>
          </div>
        </div>
      </Section>

      {/* TARIFS ----------------------------------------------------- */}
      <Section id="tarifs">
        <SectionHeading
          eyebrow="Formules"
          title="Commencez gratuitement, évoluez à votre rythme"
          description="Pro à 10 $ et Équipe à 15 $ par mois : des prix de lancement, prépayés et sans engagement."
        />
        <WithPublicPlans render={(plans) => <PricingCards plans={plans} />} />
        <p className="mt-10 text-center text-sm text-muted-foreground">
          Les prix de lancement peuvent évoluer pour les nouvelles périodes.{" "}
          <Link href="/tarifs" className="font-medium text-primary underline-offset-4 hover:underline">
            Comparer les formules en détail
          </Link>
          .
        </p>
      </Section>

      {/* FAQ -------------------------------------------------------- */}
      <Section id="faq" className="border-t bg-card/30">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.6fr] lg:gap-20">
          <SectionHeading
            align="left"
            eyebrow="Questions fréquentes"
            title="Tout ce que vous voulez savoir"
            description={
              <>
                Une autre question ?{" "}
                <a href={demoUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline-offset-4 hover:underline">
                  Écrivez-nous sur WhatsApp
                </a>
                .
              </>
            }
          />
          <Accordion className="rounded-2xl border bg-card px-6 shadow-soft">
            {FAQ.map((item) => (
              <AccordionItem key={item.q} value={item.q}>
                <AccordionTrigger className="py-5 text-[15px] hover:no-underline">{item.q}</AccordionTrigger>
                <AccordionContent className="pb-5 leading-relaxed text-muted-foreground">
                  {item.a}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </Section>

      {/* APPEL FINAL ------------------------------------------------ */}
      <section className="px-5 py-20 sm:px-8 sm:py-24">
        <div className="relative mx-auto max-w-5xl overflow-hidden rounded-3xl bg-gradient-to-br from-[#4338ca] via-[#4f46e5] to-[#0d9488] px-6 py-16 text-center text-white shadow-lift sm:px-16">
          <div className="bg-grid absolute inset-0 opacity-20 [--grid-line:rgb(255_255_255/0.15)]" aria-hidden />
          <div className="relative">
            <ClockIcon className="mx-auto size-8 opacity-80" />
            <h2 className="mx-auto mt-5 max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
              Votre prochain rapport peut être prêt dans dix minutes.
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-lg text-white/80">
              Importez un fichier, découvrez son score de qualité et laissez YomiReport faire le reste.
            </p>
            <div className="mt-9 flex flex-col justify-center gap-3 sm:flex-row">
              <Link
                href="/inscription"
                className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-white px-6 text-[15px] font-medium text-[#312e81] shadow-lg transition-transform hover:-translate-y-0.5"
              >
                Essayer gratuitement
                <ArrowRightIcon className="size-4" />
              </Link>
              <a
                href={demoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-white/30 bg-white/10 px-6 text-[15px] font-medium backdrop-blur transition-colors hover:bg-white/20"
              >
                <MessageCircleIcon className="size-4" />
                Demander une démo
              </a>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
