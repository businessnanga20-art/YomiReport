import Link from "next/link"
import {
  ArrowRightIcon,
  BotIcon,
  CheckIcon,
  CpuIcon,
  DatabaseIcon,
  EyeOffIcon,
  FileClockIcon,
  GlobeLockIcon,
  KeyRoundIcon,
  LinkIcon,
  LockIcon,
  MessageCircleIcon,
  ScrollTextIcon,
  ServerIcon,
  ShieldCheckIcon,
  TrashIcon,
  UserCogIcon,
  XIcon,
} from "lucide-react"

import { PageHero } from "@/components/marketing/page-hero"
import { Section, SectionHeading } from "@/components/marketing/section"
import { demoWhatsappUrl, publicPageMetadata } from "@/components/marketing/site-config"
import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export const metadata = publicPageMetadata({
  title: "Sécurité et confidentialité",
  description:
    "Isolation stricte de chaque organisation, hébergement en Europe, chiffrement, IA sans accès à vos données personnelles, rôles et journal d'activité : comment YomiReport protège vos données.",
  path: "/securite",
})

const PRINCIPLES = [
  {
    icon: LockIcon,
    title: "Chaque organisation est isolée",
    text: "Chaque table de la base porte l'identifiant de l'organisation et une règle de sécurité au niveau des lignes (Row Level Security). La base elle-même refuse de renvoyer les données d'une autre organisation, quelle que soit la requête.",
    points: [
      "Règles d'isolation sur toutes les tables, sans exception",
      "Tests automatisés : un membre de l'organisation A ne peut ni lire ni modifier les données de l'organisation B",
      "Fichiers rangés dans des espaces de stockage privés, cloisonnés par organisation",
    ],
  },
  {
    icon: ServerIcon,
    title: "Hébergé en Europe",
    text: "La base de données, l'authentification et le stockage des fichiers sont hébergés dans l'Union européenne (région de Francfort, Allemagne), dans le cadre du RGPD.",
    points: [
      "Base de données et fichiers dans l'Union européenne",
      "Moteur de traitement hébergé en Europe",
      "Sous-traitants listés dans l'accord de traitement des données",
    ],
  },
  {
    icon: KeyRoundIcon,
    title: "Chiffrement en transit et au repos",
    text: "Toutes les communications passent par des connexions chiffrées (HTTPS). Les fichiers importés et les jetons de connexion (KoboToolbox) sont stockés chiffrés.",
    points: [
      "Chiffrement en transit (TLS) sur toutes les connexions",
      "Fichiers bruts et jetons d'accès chiffrés au repos",
      "Rapports téléchargés via des liens signés à durée de vie courte",
    ],
  },
  {
    icon: CpuIcon,
    title: "Un moteur de calcul fermé",
    text: "Le moteur qui lit et transforme vos fichiers n'est jamais exposé au navigateur. Il n'est appelé que par nos serveurs, avec un secret partagé signé, et n'exécute que des opérations connues et testées.",
    points: [
      "Aucun appel direct depuis Internet vers le moteur",
      "Opérations de correction issues d'un catalogue fermé",
      "Chaque traitement est tracé (qui, quoi, quand, combien de lignes)",
    ],
  },
]

const ROLES = [
  {
    name: "Administrateur",
    text: "Gère les membres, l'abonnement, les réglages et la durée de conservation des données de son organisation.",
  },
  {
    name: "Analyste",
    text: "Importe, audite, corrige, analyse, crée tableaux de bord et rapports, et utilise l'assistant.",
  },
  {
    name: "Lecteur",
    text: "Consulte les tableaux de bord et télécharge les rapports. Ne peut rien modifier.",
  },
]

const GOVERNANCE = [
  {
    icon: ScrollTextIcon,
    title: "Journal d'activité",
    text: "Connexions, imports, exports, suppressions, changements de rôle : les actions sensibles sont enregistrées et consultables.",
  },
  {
    icon: FileClockIcon,
    title: "Historique et annulation",
    text: "Chaque correction crée une nouvelle version des données. Vous pouvez comparer, annuler ou restaurer n'importe quelle version.",
  },
  {
    icon: TrashIcon,
    title: "Conservation maîtrisée",
    text: "Les fichiers bruts sont supprimés automatiquement après une durée choisie par votre organisation (90 jours par défaut). Vous pouvez exporter toutes vos données ou supprimer entièrement votre organisation.",
  },
  {
    icon: LinkIcon,
    title: "Partage contrôlé",
    text: "Les liens de partage en lecture seule peuvent avoir une date d'expiration, un mot de passe, et être révoqués à tout moment.",
  },
  {
    icon: UserCogIcon,
    title: "Administration sans accès au contenu",
    text: "L'équipe qui exploite la plateforme voit uniquement des métadonnées (noms de fichiers, tailles, nombres de lignes), jamais le contenu de vos fichiers.",
  },
  {
    icon: GlobeLockIcon,
    title: "Données sensibles signalées",
    text: "Les colonnes contenant des données personnelles ou sensibles (noms, téléphones, e-mails, santé) sont repérées et signalées dès l'import.",
  },
]

export default function SecurityPage() {
  const contactUrl = demoWhatsappUrl("Bonjour, j'ai une question sur la sécurité des données dans YomiReport.")

  return (
    <>
      <PageHero
        eyebrow="Sécurité et confidentialité"
        title="Vos données restent les vôtres"
        description="La confidentialité est inscrite dans l'architecture même de YomiReport : isolation stricte de chaque organisation, hébergement en Europe et une intelligence artificielle qui ne voit jamais vos données personnelles."
      >
        <ul className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
          {["Hébergement en Europe", "Pensé pour le RGPD", "Isolation par organisation"].map((t) => (
            <li key={t} className="inline-flex items-center gap-1.5">
              <ShieldCheckIcon className="size-4 text-brand-accent" aria-hidden />
              {t}
            </li>
          ))}
        </ul>
      </PageHero>

      {/* PRINCIPES -------------------------------------------------- */}
      <Section>
        <SectionHeading
          eyebrow="Fondations"
          title="Quatre garanties techniques"
          description="Des protections appliquées par la plateforme elle-même, pas seulement par des procédures."
        />
        <div className="grid gap-5 md:grid-cols-2">
          {PRINCIPLES.map((p) => (
            <article key={p.title} className="rounded-2xl border bg-card p-7 shadow-soft">
              <div className="flex size-11 items-center justify-center rounded-xl bg-primary/8 text-primary">
                <p.icon className="size-5" aria-hidden />
              </div>
              <h3 className="mt-5 text-lg font-semibold">{p.title}</h3>
              <p className="mt-2 leading-relaxed text-muted-foreground">{p.text}</p>
              <ul className="mt-5 space-y-2.5 border-t pt-5 text-sm">
                {p.points.map((pt) => (
                  <li key={pt} className="flex gap-2.5">
                    <CheckIcon className="mt-0.5 size-4 shrink-0 text-brand-accent" aria-hidden />
                    {pt}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </Section>

      {/* IA ----------------------------------------------------------- */}
      <Section id="ia" className="relative overflow-hidden border-t bg-[#0a0d14] text-[#e6e9f2]">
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
              Intelligence artificielle
            </p>
            <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
              L&apos;IA ne voit pas vos données personnelles.
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-[#a3acbd]">
              L&apos;assistant comprend votre question et propose un plan. Les calculs sont faits par
              notre moteur, sur nos serveurs, à partir de vos données — sans jamais les transmettre à
              l&apos;IA.
            </p>
            <ol className="mt-10 space-y-6">
              {[
                {
                  icon: EyeOffIcon,
                  title: "Seulement la structure et des statistiques",
                  text: "L'IA reçoit les noms et types de colonnes, des statistiques agrégées et quelques exemples masqués (par exemple « A*** K*** » ou « 6** ** ** 03 »).",
                },
                {
                  icon: BotIcon,
                  title: "Un plan, pas du code",
                  text: "L'IA répond par un plan structuré, vérifié par un schéma strict. Aucun code produit par l'IA n'est exécuté tel quel sur nos serveurs.",
                },
                {
                  icon: DatabaseIcon,
                  title: "Les calculs restent chez nous",
                  text: "Le moteur exécute le plan avec des opérations connues, puis vous présente le résultat et la méthode suivie.",
                },
              ].map((s, i) => (
                <li key={s.title} className="flex gap-4">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-sm font-semibold text-[#a5b4fc]">
                    {i + 1}
                  </span>
                  <div>
                    <p className="font-semibold">{s.title}</p>
                    <p className="mt-1 text-sm leading-relaxed text-[#a3acbd]">{s.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="self-center rounded-2xl border border-white/10 bg-white/[0.03] p-6 sm:p-8">
            <p className="font-semibold">Ce que l&apos;IA reçoit — et ce qu&apos;elle ne reçoit jamais</p>
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-[#34d399]/25 bg-[#34d399]/[0.06] p-4">
                <p className="text-xs font-medium tracking-wider text-[#34d399] uppercase">Transmis</p>
                <ul className="mt-3 space-y-2 text-sm">
                  {[
                    "Noms et types des colonnes",
                    "Statistiques agrégées",
                    "Exemples masqués",
                    "Votre question",
                  ].map((t) => (
                    <li key={t} className="flex gap-2">
                      <CheckIcon className="mt-0.5 size-4 shrink-0 text-[#34d399]" aria-hidden />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border border-[#f87171]/25 bg-[#f87171]/[0.06] p-4">
                <p className="text-xs font-medium tracking-wider text-[#f87171] uppercase">Jamais transmis</p>
                <ul className="mt-3 space-y-2 text-sm">
                  {[
                    "Vos lignes de données",
                    "Noms et prénoms",
                    "Téléphones, e-mails",
                    "Données de santé",
                  ].map((t) => (
                    <li key={t} className="flex gap-2">
                      <XIcon className="mt-0.5 size-4 shrink-0 text-[#f87171]" aria-hidden />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </Section>

      {/* RÔLES ------------------------------------------------------- */}
      <Section>
        <SectionHeading
          eyebrow="Accès"
          title="Chacun a exactement les droits nécessaires"
          description="Trois rôles par organisation. Un même utilisateur peut appartenir à plusieurs organisations, avec un rôle différent dans chacune."
        />
        <div className="grid gap-5 md:grid-cols-3">
          {ROLES.map((r) => (
            <div key={r.name} className="rounded-2xl border bg-card p-6 shadow-soft">
              <p className="font-mono text-xs font-medium tracking-wider text-primary uppercase">Rôle</p>
              <h3 className="mt-2 text-lg font-semibold">{r.name}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{r.text}</p>
            </div>
          ))}
        </div>
      </Section>

      {/* GOUVERNANCE ------------------------------------------------- */}
      <Section className="border-t bg-card/30">
        <SectionHeading
          eyebrow="Traçabilité et conservation"
          title="Vous gardez le contrôle, de l'import à la suppression"
        />
        <div className="grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {GOVERNANCE.map((g) => (
            <div key={g.title}>
              <g.icon className="size-5 text-primary" aria-hidden />
              <h3 className="mt-3 font-semibold">{g.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{g.text}</p>
            </div>
          ))}
        </div>
      </Section>

      {/* DOCUMENTS ET CONTACT ---------------------------------------- */}
      <section className="px-5 py-20 sm:px-8">
        <div className="mx-auto grid max-w-5xl gap-8 rounded-3xl border bg-card p-8 shadow-lift sm:p-12 md:grid-cols-[1.3fr_1fr] md:items-center">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
              Une question de sécurité ou de conformité ?
            </h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              Consultez nos documents ou écrivez-nous : nous répondons aux questions de sécurité
              et de conformité, les vôtres comme celles de vos partenaires et bailleurs.
            </p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <a
                href={contactUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonVariants({ size: "lg" }), "h-11 px-5")}
              >
                <MessageCircleIcon data-icon="inline-start" />
                Nous écrire
              </a>
              <Link href="/inscription" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-11 px-5")}>
                Essayer gratuitement
                <ArrowRightIcon data-icon="inline-end" />
              </Link>
            </div>
          </div>
          <ul className="space-y-2">
            {[
              { href: "/confidentialite", label: "Politique de confidentialité" },
              { href: "/accord-traitement-donnees", label: "Accord de traitement des données" },
              { href: "/conditions", label: "Conditions d'utilisation" },
            ].map((d) => (
              <li key={d.href}>
                <Link
                  href={d.href}
                  className="group flex items-center justify-between rounded-xl border px-4 py-3 text-sm font-medium transition-colors hover:border-primary/40 hover:bg-primary/[0.03]"
                >
                  {d.label}
                  <ArrowRightIcon
                    className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                    aria-hidden
                  />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  )
}
