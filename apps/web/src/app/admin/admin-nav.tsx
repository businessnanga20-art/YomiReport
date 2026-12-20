"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  ActivityIcon,
  ArrowLeftIcon,
  BarChart3Icon,
  BotIcon,
  Building2Icon,
  CreditCardIcon,
  HeartPulseIcon,
  LayoutDashboardIcon,
  type LucideIcon,
  SettingsIcon,
  UsersIcon,
} from "lucide-react"

import { cn } from "@/lib/utils"

const items: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/admin", label: "Vue d'ensemble", icon: LayoutDashboardIcon },
  { href: "/admin/utilisateurs", label: "Utilisateurs", icon: UsersIcon },
  { href: "/admin/organisations", label: "Organisations", icon: Building2Icon },
  { href: "/admin/utilisation", label: "Utilisation", icon: BarChart3Icon },
  { href: "/admin/couts-ia", label: "Coûts IA", icon: BotIcon },
  { href: "/admin/paiements", label: "Paiements", icon: CreditCardIcon },
  { href: "/admin/journal", label: "Journal d'activité", icon: ActivityIcon },
  { href: "/admin/sante", label: "Santé", icon: HeartPulseIcon },
  { href: "/admin/reglages", label: "Réglages", icon: SettingsIcon },
]

export function AdminNav({ pendingPayments }: { pendingPayments: number }) {
  const pathname = usePathname()
  return (
    <nav aria-label="Administration" className="flex gap-1 overflow-x-auto lg:flex-col">
      {items.map((item) => {
        const active = item.href === "/admin" ? pathname === "/admin" : pathname === item.href || pathname.startsWith(item.href + "/")
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-9 shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] font-medium transition-colors",
              active ? "bg-sidebar-accent text-foreground" : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground"
            )}
          >
            <item.icon className={cn("size-[17px] shrink-0", active && "text-primary")} />
            <span>{item.label}</span>
            {item.href === "/admin/paiements" && pendingPayments > 0 && (
              <span className="ml-auto rounded-full bg-severity-major/15 px-1.5 text-[11px] font-semibold text-severity-major tabular-nums">
                {pendingPayments}
              </span>
            )}
          </Link>
        )
      })}
      <div className="my-2 hidden h-px bg-sidebar-border lg:block" />
      <Link
        href="/projets"
        className="flex h-9 shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent/60 hover:text-foreground"
      >
        <ArrowLeftIcon className="size-[17px]" />
        Retour à l&apos;application
      </Link>
    </nav>
  )
}
