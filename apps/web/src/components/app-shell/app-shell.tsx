"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useState } from "react"
import {
  ChevronRightIcon,
  MenuIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PlusIcon,
  SearchIcon,
} from "lucide-react"

import { Logo, LogoMark } from "@/components/brand/logo"
import { ThemeToggle } from "@/components/theme/theme-toggle"
import { Button, buttonVariants } from "@/components/ui/button"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useLocalValue } from "@/lib/local-store"
import { cn } from "@/lib/utils"
import { CommandPalette } from "./command-palette"
import { canEdit } from "@/lib/roles"
import { adminNav, allNav, appNav, appNavSecondary, filterNav, type NavItem } from "./nav"
import { NotificationBell } from "./notification-bell"
import { OrgSwitcher } from "./org-switcher"
import { ShellProvider, type ShellSession, useShell } from "./shell-context"
import { UserMenu } from "./user-menu"

const COLLAPSE_KEY = "yomireport-sidebar-collapsed"

function NavLink({
  item,
  collapsed,
  onNavigate,
}: {
  item: NavItem
  collapsed: boolean
  onNavigate?: () => void
}) {
  const pathname = usePathname()
  const active = pathname === item.href || pathname.startsWith(item.href + "/")

  const link = (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] font-medium transition-colors duration-150",
        active
          ? "bg-sidebar-accent text-foreground"
          : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
        collapsed && "justify-center px-0"
      )}
    >
      {active && (
        <span className="absolute top-2 bottom-2 -left-3 w-[3px] rounded-r-full bg-primary" aria-hidden />
      )}
      <item.icon className={cn("size-[17px] shrink-0", active && "text-primary")} />
      {!collapsed && <span className="truncate">{item.label}</span>}
    </Link>
  )

  if (!collapsed) return link
  return (
    <Tooltip>
      <TooltipTrigger render={link} />
      <TooltipContent side="right">{item.label}</TooltipContent>
    </Tooltip>
  )
}

function SidebarContent({
  collapsed,
  onNavigate,
}: {
  collapsed: boolean
  onNavigate?: () => void
}) {
  const { role, user } = useShell()
  return (
    <div className="flex h-full flex-col">
      <div className={cn("flex h-14 items-center px-4", collapsed && "justify-center px-0")}>
        <Link href="/projets" onClick={onNavigate} aria-label="YomiReport">
          {collapsed ? <LogoMark /> : <Logo />}
        </Link>
      </div>

      <div className="px-3 pb-2">
        <OrgSwitcher collapsed={collapsed} />
      </div>

      <nav aria-label="Navigation de l'application" className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3 py-2">
        {filterNav(appNav, role).map((item) => (
          <NavLink key={item.href} item={item} collapsed={collapsed} onNavigate={onNavigate} />
        ))}
        {filterNav(appNavSecondary, role).length > 0 && <div className="my-3 h-px bg-sidebar-border" />}
        {filterNav(appNavSecondary, role).map((item) => (
          <NavLink key={item.href} item={item} collapsed={collapsed} onNavigate={onNavigate} />
        ))}
        {user.isSuperAdmin && (
          <div className="mt-auto pt-3">
            {!collapsed && (
              <p className="mb-1.5 px-2.5 text-[11px] font-medium tracking-wider text-muted-foreground/70 uppercase">
                Plateforme
              </p>
            )}
            {adminNav.map((item) => (
              <NavLink key={item.href} item={item} collapsed={collapsed} onNavigate={onNavigate} />
            ))}
          </div>
        )}
      </nav>

      <div className="border-t border-sidebar-border p-3">
        <UserMenu collapsed={collapsed} />
      </div>
    </div>
  )
}

function Breadcrumb() {
  const pathname = usePathname()
  const { org } = useShell()
  const current = allNav.find((n) => pathname === n.href || pathname.startsWith(n.href + "/"))

  return (
    <nav aria-label="Fil d'Ariane" className="flex min-w-0 items-center gap-1.5 text-sm">
      <span className="hidden max-w-48 truncate text-muted-foreground sm:inline">{org.name}</span>
      <ChevronRightIcon className="hidden size-3.5 shrink-0 text-muted-foreground/60 sm:inline" />
      <span className="truncate font-medium">{current?.label ?? "Accueil"}</span>
    </nav>
  )
}

export function AppShell({
  session,
  banner,
  children,
}: {
  session: ShellSession
  /** Bandeaux serveur (annonces, abonnement) affichés sous l'en-tête. */
  banner?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <ShellProvider value={session}>
      <ShellFrame banner={banner}>{children}</ShellFrame>
    </ShellProvider>
  )
}

function ShellFrame({ banner, children }: { banner?: React.ReactNode; children: React.ReactNode }) {
  const { role } = useShell()
  const [collapsedFlag, setCollapsedFlag] = useLocalValue<"0" | "1">(COLLAPSE_KEY, "0")
  const collapsed = collapsedFlag === "1"
  const [mobileOpen, setMobileOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)

  const toggleCollapsed = () => setCollapsedFlag(collapsed ? "0" : "1")

  return (
    <div className="flex min-h-screen flex-1">
      {/* Barre latérale — ordinateur */}
      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 border-r border-sidebar-border bg-sidebar transition-[width] duration-200 ease-out lg:block",
          collapsed ? "w-[68px]" : "w-[248px]"
        )}
      >
        <SidebarContent collapsed={collapsed} />
      </aside>

      {/* Barre latérale — téléphone */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-[272px] bg-sidebar p-0" showCloseButton={false}>
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SidebarContent collapsed={false} onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/80 px-3 backdrop-blur-xl sm:px-5">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Ouvrir la navigation"
          >
            <MenuIcon className="size-[18px]" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="hidden text-muted-foreground lg:inline-flex"
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Déplier la barre latérale" : "Replier la barre latérale"}
          >
            {collapsed ? <PanelLeftOpenIcon className="size-[17px]" /> : <PanelLeftCloseIcon className="size-[17px]" />}
          </Button>

          <Breadcrumb />

          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="hidden h-8 w-64 items-center gap-2 rounded-lg border bg-card px-2.5 text-sm text-muted-foreground shadow-soft transition-colors hover:text-foreground md:flex"
            >
              <SearchIcon className="size-3.5" />
              <span>Rechercher…</span>
              <kbd className="ml-auto rounded border bg-surface-2 px-1.5 font-mono text-[10.5px]">Ctrl K</kbd>
            </button>
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setPaletteOpen(true)}
              aria-label="Rechercher"
            >
              <SearchIcon className="size-[17px]" />
            </Button>
            <NotificationBell />
            <ThemeToggle />
            {canEdit(role) && (
              <Link href="/projets?nouveau=1" className={cn(buttonVariants(), "h-8 px-3")}>
                <PlusIcon data-icon="inline-start" />
                <span className="hidden sm:inline">Nouveau projet</span>
                <span className="sm:hidden">Nouveau</span>
              </Link>
            )}
          </div>
        </header>

        {banner}

        <main id="contenu" className="min-w-0 flex-1">
          {children}
        </main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  )
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string
  description?: string
  actions?: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </div>
  )
}
