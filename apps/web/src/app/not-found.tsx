import Link from "next/link"
import { CompassIcon } from "lucide-react"

import { Logo } from "@/components/brand/logo"
import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export default function NotFound() {
  return (
    <main className="relative flex min-h-screen flex-1 flex-col items-center justify-center overflow-hidden px-6 text-center">
      <div className="bg-grid mask-radial absolute inset-0 -z-10" aria-hidden />
      <Link href="/" className="mb-12">
        <Logo />
      </Link>
      <div className="mb-5 flex size-12 items-center justify-center rounded-xl border bg-card shadow-soft">
        <CompassIcon className="size-5 text-primary" aria-hidden />
      </div>
      <p className="font-mono text-sm text-muted-foreground">Erreur 404</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">Cette page est introuvable</h1>
      <p className="mt-3 max-w-md text-muted-foreground">
        Le lien est peut-être incorrect, ou la page a été déplacée ou supprimée.
      </p>
      <Link href="/" className={cn(buttonVariants({ size: "lg" }), "mt-8 h-10 px-4")}>
        Retour à l&apos;accueil
      </Link>
    </main>
  )
}
