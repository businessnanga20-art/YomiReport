"use client"

import Link from "next/link"
import { useTransition } from "react"
import { LogOutIcon, MoonIcon, SunIcon, UserIcon } from "lucide-react"

import { signOutAction } from "@/app/(auth)/actions"
import { useTheme } from "@/components/theme/theme-provider"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ROLE_LABELS } from "@/lib/roles"
import { cn } from "@/lib/utils"
import { initials, useShell } from "./shell-context"

export function UserMenu({ collapsed }: { collapsed: boolean }) {
  const { resolvedTheme, setTheme } = useTheme()
  const { user, role } = useShell()
  const [pending, startTransition] = useTransition()
  const name = user.fullName || user.email

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring",
          collapsed && "justify-center"
        )}
        aria-label="Menu du compte"
      >
        <Avatar className="size-7">
          <AvatarFallback className="bg-surface-2 text-[11px] font-medium">{initials(name)}</AvatarFallback>
        </Avatar>
        {!collapsed && (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium">{name}</span>
            <span className="block truncate text-[11px] text-muted-foreground">
              {user.isSuperAdmin ? "Super-administrateur" : ROLE_LABELS[role]}
            </span>
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="truncate">{user.email}</DropdownMenuLabel>
          <DropdownMenuItem render={<Link href="/profil" />}>
            <UserIcon />
            Mon profil
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
            {resolvedTheme === "dark" ? <SunIcon /> : <MoonIcon />}
            Mode {resolvedTheme === "dark" ? "clair" : "sombre"}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={pending} onClick={() => startTransition(() => signOutAction())}>
          <LogOutIcon />
          {pending ? "Déconnexion…" : "Se déconnecter"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
