"use client"

import Link from "next/link"
import { useTransition } from "react"
import { CheckIcon, ChevronsUpDownIcon, Loader2Icon, PlusIcon } from "lucide-react"
import { toast } from "sonner"

import { switchOrganizationAction } from "@/app/(auth)/actions"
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

function OrgBadge({ name, logoUrl, className }: { name: string; logoUrl: string | null; className?: string }) {
  if (logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logoUrl} alt="" className={cn("shrink-0 rounded-md border bg-white object-contain", className)} />
  }
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-primary to-brand-accent font-semibold text-white",
        className
      )}
    >
      {initials(name)}
    </span>
  )
}

function planLabel(status: string | null, planName: string | null): string {
  if (status === "essai") return "Essai gratuit"
  if (status === "expire") return "Abonnement expiré"
  if (status === "suspendu") return "Abonnement suspendu"
  return planName ? `Formule ${planName}` : "Sans abonnement"
}

export function OrgSwitcher({ collapsed }: { collapsed: boolean }) {
  const { org, orgs, role } = useShell()
  const [pending, startTransition] = useTransition()

  const switchTo = (id: string) => {
    if (id === org.id) return
    startTransition(async () => {
      const result = await switchOrganizationAction(id)
      if (result && !result.ok) toast.error(result.error)
    })
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring",
          collapsed && "justify-center"
        )}
        aria-label="Changer d'organisation"
      >
        {pending ? (
          <span className="flex size-7 items-center justify-center">
            <Loader2Icon className="size-4 animate-spin text-muted-foreground" />
          </span>
        ) : (
          <OrgBadge name={org.name} logoUrl={org.logoUrl} className="size-7 text-[11px]" />
        )}
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium">{org.name}</span>
              <span className="block truncate text-[11px] text-muted-foreground">
                {planLabel(org.subscriptionStatus, org.planName)} · {ROLE_LABELS[role]}
              </span>
            </span>
            <ChevronsUpDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Organisations</DropdownMenuLabel>
          {orgs.map((o) => (
            <DropdownMenuItem key={o.id} onClick={() => switchTo(o.id)}>
              <OrgBadge name={o.name} logoUrl={o.logoUrl} className="size-5 text-[9px]" />
              <span className="min-w-0 flex-1 truncate">{o.name}</span>
              {o.id === org.id && <CheckIcon className="ml-auto" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<Link href="/organisation/nouvelle" />}>
          <PlusIcon />
          Créer une organisation
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
