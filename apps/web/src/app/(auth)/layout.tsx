import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { Logo } from "@/components/brand/logo"
import { ThemeToggle } from "@/components/theme/theme-toggle"
import { Skeleton } from "@/components/ui/skeleton"

export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

/** Pages liées à la session et à l'adresse : rendues à la demande. */
export const instant = false

function FormSkeleton() {
  return (
    <div className="space-y-4" aria-busy aria-label="Chargement">
      <Skeleton className="h-7 w-2/3" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="mt-6 h-9 w-full" />
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-9 w-full" />
    </div>
  )
}

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="relative flex min-h-screen flex-1 flex-col bg-background">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(60%_100%_at_50%_0%,color-mix(in_oklch,var(--brand)_14%,transparent),transparent)]"
        aria-hidden
      />
      <header className="relative flex h-16 items-center justify-between px-5 sm:px-8">
        <Link href="/" aria-label="Retour à l'accueil de YomiReport">
          <Logo />
        </Link>
        <ThemeToggle />
      </header>
      <main id="contenu" className="relative flex flex-1 items-start justify-center px-4 pt-6 pb-16 sm:pt-12">
        <div className="w-full max-w-[440px] rounded-xl border bg-card p-6 shadow-soft sm:p-8">
          <Suspense fallback={<FormSkeleton />}>{children}</Suspense>
        </div>
      </main>
      <footer className="relative pb-6 text-center text-xs text-muted-foreground">
        Données hébergées en Europe · <Link href="/securite" className="underline-offset-4 hover:underline">Sécurité</Link> ·{" "}
        <Link href="/confidentialite" className="underline-offset-4 hover:underline">Confidentialité</Link>
      </footer>
    </div>
  )
}
