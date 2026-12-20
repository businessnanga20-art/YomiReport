import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { ShieldCheckIcon } from "lucide-react"

import { PageSkeleton } from "@/components/app-shell/app-shell-skeleton"
import { Logo } from "@/components/brand/logo"
import { ThemeToggle } from "@/components/theme/theme-toggle"
import { Skeleton } from "@/components/ui/skeleton"
import { requireSuperAdmin } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import { AdminNav } from "./admin-nav"

export const metadata: Metadata = {
  title: { default: "Administration", template: "%s · Administration · YomiReport" },
  robots: { index: false, follow: false },
}

/** Espace réservé au super-administrateur : rendu à la demande. */
export const instant = false

async function AdminSidebar() {
  const user = await requireSuperAdmin()
  const supabase = await createClient()
  const { count } = await supabase.from("payments").select("id", { count: "exact", head: true }).eq("status", "en_attente")
  return (
    <>
      <AdminNav pendingPayments={count ?? 0} />
      <p className="mt-auto hidden truncate px-2.5 pt-4 text-xs text-muted-foreground lg:block" title={user.email}>
        {user.email}
      </p>
    </>
  )
}

async function AdminGate({ children }: { children: React.ReactNode }) {
  await requireSuperAdmin()
  return <>{children}</>
}

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="flex min-h-screen flex-1 flex-col lg:flex-row">
      <aside className="shrink-0 border-b border-sidebar-border bg-sidebar lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[248px] lg:flex-col lg:border-r lg:border-b-0">
        <div className="flex h-14 items-center justify-between gap-2 px-4">
          <Link href="/admin" aria-label="Administration YomiReport">
            <Logo />
          </Link>
          <ThemeToggle />
        </div>
        <div className="flex items-center gap-1.5 px-4 pb-2 text-[11px] font-medium tracking-wider text-muted-foreground/80 uppercase">
          <ShieldCheckIcon className="size-3.5 text-primary" aria-hidden />
          Super-administration
        </div>
        <div className="flex flex-1 flex-col px-3 pb-3">
          <Suspense
            fallback={
              <div className="space-y-2">
                {Array.from({ length: 9 }).map((_, i) => (
                  <Skeleton key={i} className="h-8 w-full" />
                ))}
              </div>
            }
          >
            <AdminSidebar />
          </Suspense>
        </div>
      </aside>
      <main id="contenu" className="min-w-0 flex-1">
        <Suspense fallback={<PageSkeleton />}>
          <AdminGate>{children}</AdminGate>
        </Suspense>
      </main>
    </div>
  )
}
