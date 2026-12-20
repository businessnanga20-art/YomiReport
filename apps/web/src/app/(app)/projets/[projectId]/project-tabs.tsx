"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import type { Role } from "@/lib/roles"
import { cn } from "@/lib/utils"

const TABS: { slug: string; label: string; roles?: Role[] }[] = [
  { slug: "", label: "Données", roles: ["org_admin", "analyst"] },
  { slug: "audit", label: "Audit", roles: ["org_admin", "analyst"] },
  { slug: "corrections", label: "Corrections", roles: ["org_admin", "analyst"] },
  { slug: "indicateurs", label: "Indicateurs" },
  { slug: "tableaux-de-bord", label: "Tableaux de bord" },
  { slug: "rapports", label: "Rapports" },
  { slug: "assistant", label: "Assistant", roles: ["org_admin", "analyst"] },
  { slug: "historique", label: "Historique", roles: ["org_admin", "analyst"] },
]

export function visibleTabs(role: Role) {
  return TABS.filter((t) => !t.roles || t.roles.includes(role))
}

export function ProjectTabs({ projectId, role }: { projectId: string; role: Role }) {
  const pathname = usePathname()
  const base = `/projets/${projectId}`

  return (
    <nav aria-label="Sections du projet" className="-mb-px flex gap-1 overflow-x-auto">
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
          </Link>
        )
      })}
    </nav>
  )
}
