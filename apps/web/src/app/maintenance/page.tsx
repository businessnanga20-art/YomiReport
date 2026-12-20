import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { WrenchIcon } from "lucide-react"

import { Logo } from "@/components/brand/logo"
import { getPlatformSettings } from "@/lib/platform-settings"

export const metadata: Metadata = {
  title: "Maintenance en cours",
  robots: { index: false, follow: false },
}

async function MaintenanceMessage() {
  const settings = await getPlatformSettings()
  return (
    <p className="mt-3 max-w-md text-muted-foreground">
      {settings.maintenanceMessage ||
        "YomiReport fait l'objet d'une maintenance programmée. Vos données sont en sécurité. Merci de revenir dans quelques instants."}
    </p>
  )
}

export default function MaintenancePage() {
  return (
    <main className="relative flex min-h-screen flex-1 flex-col items-center justify-center overflow-hidden px-6 text-center">
      <div className="bg-grid mask-radial absolute inset-0 -z-10" aria-hidden />
      <Link href="/" className="mb-12">
        <Logo />
      </Link>
      <div className="mb-5 flex size-12 items-center justify-center rounded-xl border bg-card shadow-soft">
        <WrenchIcon className="size-5 text-primary" aria-hidden />
      </div>
      <h1 className="text-3xl font-semibold tracking-tight">Maintenance en cours</h1>
      <Suspense fallback={<p className="mt-3 max-w-md text-muted-foreground">Chargement…</p>}>
        <MaintenanceMessage />
      </Suspense>
      <p className="mt-8 text-xs text-muted-foreground">
        Administrateur de la plateforme ?{" "}
        <Link href="/connexion" className="font-medium text-primary hover:underline">
          Se connecter
        </Link>
      </p>
    </main>
  )
}
