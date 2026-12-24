"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import type { Role } from "@/lib/roles"
import { cn } from "@/lib/utils"

const TABS: { slug: string; label: string; roles?: Role[] }[] = [
  { slug: "", label: "Données", roles: ["org_admin", "analyst"] },
  { slug: "audit", label: "Audit", roles: ["org_admin", "analyst"] },
  { slug: "corrections", label: "Corrections", roles: ["org_admin", "analyst"] },
  { slug: "decouvertes", label: "Découvertes", roles: ["org_admin", "analyst"] },
  { slug: "indicateurs", label: "Indicateurs" },
  { slug: "tableaux-de-bord", label: "Tableaux de bord" },
  { slug: "recits", label: "Récits" },
  { slug: "alertes", label: "Alertes" },
  { slug: "rapports", label: "Rapports" },
  { slug: "taches", label: "Tâches", roles: ["org_admin", "analyst"] },
  { slug: "assistant", label: "Assistant", roles: ["org_admin", "analyst"] },
  { slug: "historique", label: "Historique", roles: ["org_admin", "analyst"] },
]

export function visibleTabs(role: Role) {
  return TABS.filter((t) => !t.roles || t.roles.includes(role))
}

export function ProjectTabs({ projectId, role, unreadAlerts = 0 }: { projectId: string; role: Role; unreadAlerts?: number }) {
  const pathname = usePathname()
  const base = `/projets/${projectId}`

  return (
    <nav aria-label="Sections du projet" className="-mb-px flex gap-1 overflow-x-auto sm:flex-wrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {visibleTabs(role).map((tab) => {
        const href = tab.slug ? `${base}/${tab.slug}` : base
        const active = tab.slug
          ? pathname === href || pathname.startsWith(href + "/")
          : pathname === base || pathname.startsWith(`${base}/donnees`)
        return (
          <Link
            key={tab.slug}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "shrink-0 border-b-2 px-3 pt-1 pb-2.5 text-sm font-medium whitespace-nowrap transition-colors",
              active
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:border-border hover:text-foreground"
            )}
          >
            {tab.label}
            {tab.slug === "alertes" && unreadAlerts > 0 && (
              <span className="ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-severity-blocking px-1.5 text-xs font-semibold text-white tabular-nums">
                {unreadAlerts > 99 ? "99+" : unreadAlerts}
                <span className="sr-only"> alerte(s) non lue(s)</span>
              </span>
            )}
          </Link>
        )
      })}
    </nav>
  )
}
