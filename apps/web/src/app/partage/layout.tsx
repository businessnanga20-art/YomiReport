import type { Metadata } from "next"
import Link from "next/link"
import { EyeIcon } from "lucide-react"

import { Logo } from "@/components/brand/logo"
import { ThemeToggle } from "@/components/theme/theme-toggle"

export const metadata: Metadata = {
  title: "Contenu partagé",
  description: "Tableau de bord ou rapport partagé en lecture seule avec YomiReport.",
  // Les liens de partage sont privés : jamais indexés par les moteurs de recherche.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

/** Mise en page minimale des contenus partagés en lecture seule (sans navigation du site). */
export default function ShareLayout({ children }: LayoutProps<"/partage">) {
  return (
    <>
      <header className="border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link href="/" aria-label="YomiReport — accueil" className="rounded-md">
            <Logo />
          </Link>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground">
              <EyeIcon className="size-3.5" aria-hidden />
              Lecture seule
            </span>
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main id="contenu" className="flex flex-1 flex-col">
        {children}
      </main>
      <footer className="border-t">
        <div className="mx-auto flex max-w-7xl flex-col gap-1 px-5 py-5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>
            Créé avec{" "}
            <Link href="/" className="font-medium text-foreground underline-offset-4 hover:underline">
              YomiReport
            </Link>{" "}
            — audit, nettoyage, indicateurs et rapports.
          </p>
          <p>Données hébergées en Europe.</p>
        </div>
      </footer>
    </>
  )
}
