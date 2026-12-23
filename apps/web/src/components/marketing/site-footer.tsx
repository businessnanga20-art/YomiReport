import Link from "next/link"
import { MessageCircleIcon, ServerIcon } from "lucide-react"

import { Logo } from "@/components/brand/logo"
import { demoWhatsappUrl, FOUNDER_LINKS } from "@/components/marketing/site-config"

const columns = [
  {
    title: "Produit",
    links: [
      { href: "/#fonctionnalites", label: "Fonctionnalités" },
      { href: "/#domaines", label: "Domaines couverts" },
      { href: "/tarifs", label: "Tarifs" },
      { href: "/securite", label: "Sécurité" },
    ],
  },
  {
    title: "Compte",
    links: [
      { href: "/inscription", label: "Essayer gratuitement" },
      { href: "/connexion", label: "Connexion" },
      { href: "/#faq", label: "Questions fréquentes" },
    ],
  },
  {
    title: "Légal",
    links: [
      { href: "/conditions", label: "Conditions d'utilisation" },
      { href: "/confidentialite", label: "Confidentialité" },
      { href: "/accord-traitement-donnees", label: "Accord de traitement des données" },
    ],
  },
]

const founderLinks = [
  { href: FOUNDER_LINKS.booking, label: "Prendre rendez-vous" },
  { href: FOUNDER_LINKS.portfolio, label: "Portfolio" },
  { href: FOUNDER_LINKS.linkedin, label: "LinkedIn" },
]

export function SiteFooter() {
  return (
    <footer className="border-t bg-card/40">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 sm:px-8 sm:grid-cols-2 lg:grid-cols-[1.4fr_repeat(4,1fr)]">
        <div className="max-w-xs">
          <Link href="/" aria-label="YomiReport — accueil" className="inline-block rounded-md">
            <Logo />
          </Link>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            Audit, nettoyage, indicateurs et rapports pour les organisations francophones.
          </p>
          <p className="mt-5 inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-xs font-medium">
            <ServerIcon className="size-3.5 text-brand-accent" aria-hidden />
            Données hébergées en Europe
          </p>
          <a
            href={demoWhatsappUrl()}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 flex w-fit items-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            <MessageCircleIcon className="size-4" aria-hidden />
            Demander une démo sur WhatsApp
          </a>
        </div>
        {columns.map((col) => (
          <nav key={col.title} aria-label={col.title}>
            <p className="text-sm font-semibold">{col.title}</p>
            <ul className="mt-4 space-y-2.5">
              {col.links.map((l) => (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
        <nav aria-label="Le fondateur">
          <p className="text-sm font-semibold">Le fondateur</p>
          <ul className="mt-4 space-y-2.5">
            {founderLinks.map((l) => (
              <li key={l.href}>
                <a
                  href={l.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                >
                  {l.label}
                  <span className="sr-only"> (nouvel onglet)</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <div className="border-t">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-5 py-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>© 2026 YomiReport. Tous droits réservés.</p>
          <p>Conçu pour les organisations d&apos;Afrique francophone et d&apos;ailleurs.</p>
        </div>
      </div>
    </footer>
  )
}
