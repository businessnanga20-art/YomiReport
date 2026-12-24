import {
  BotIcon,
  CreditCardIcon,
  DatabaseIcon,
  FileTextIcon,
  FolderKanbanIcon,
  type LucideIcon,
  MessageSquareTextIcon,
  PaletteIcon,
  SettingsIcon,
  ShieldCheckIcon,
  WrenchIcon,
} from "lucide-react"

import type { Role } from "@/lib/auth"

export type NavItem = { href: string; label: string; icon: LucideIcon; roles?: Role[] }

/** Menu principal. `roles` absent = visible par tous les membres. */
export const appNav: NavItem[] = [
  { href: "/projets", label: "Projets", icon: FolderKanbanIcon },
  { href: "/assistant", label: "Assistant", icon: MessageSquareTextIcon, roles: ["org_admin", "analyst"] },
  { href: "/agents", label: "Agents", icon: BotIcon, roles: ["org_admin", "analyst"] },
  { href: "/rapports", label: "Rapports", icon: FileTextIcon },
  { href: "/sources", label: "Sources", icon: DatabaseIcon, roles: ["org_admin", "analyst"] },
  { href: "/outils", label: "Outils", icon: WrenchIcon, roles: ["org_admin", "analyst"] },
]

export const appNavSecondary: NavItem[] = [
  { href: "/reglages", label: "Réglages", icon: SettingsIcon, roles: ["org_admin"] },
  { href: "/abonnement", label: "Abonnement", icon: CreditCardIcon, roles: ["org_admin"] },
]

/** Réservé au super-administrateur de la plateforme. */
export const adminNav: NavItem[] = [
  { href: "/admin", label: "Administration", icon: ShieldCheckIcon },
  { href: "/composants", label: "Composants", icon: PaletteIcon },
]

export const allNav = [...appNav, ...appNavSecondary, ...adminNav]

export function filterNav(items: NavItem[], role: Role | null): NavItem[] {
  return items.filter((item) => !item.roles || (role !== null && item.roles.includes(role)))
}
