import type { LucideIcon } from "lucide-react"

import { PageHeader } from "@/components/app-shell/app-shell"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { SUBSCRIPTION_STATUS_LABELS } from "@/lib/billing-schemas"
import { isPast } from "@/lib/format"
import { cn } from "@/lib/utils"

export function AdminPage({
  title,
  description,
  actions,
  children,
}: {
  title: string
  description?: string
  actions?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8 sm:px-8">
      <PageHeader title={title} description={description} actions={actions} />
      {children}
    </div>
  )
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "default",
}: {
  label: string
  value: React.ReactNode
  hint?: React.ReactNode
  icon?: LucideIcon
  tone?: "default" | "warn" | "danger" | "success"
}) {
  return (
    <div className="rounded-xl border bg-card p-4 shadow-soft">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] text-muted-foreground">{label}</p>
        {Icon && <Icon className="size-4 text-muted-foreground" aria-hidden />}
      </div>
      <p
        className={cn(
          "mt-2 text-2xl font-semibold tracking-tight tabular-nums",
          tone === "warn" && "text-severity-major",
          tone === "danger" && "text-severity-blocking",
          tone === "success" && "text-success"
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function AdminSkeleton({ cards = 4, rows = 6 }: { cards?: number; rows?: number }) {
  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8 sm:px-8" aria-busy aria-label="Chargement">
      <div className="space-y-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: cards }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      <div className="space-y-2">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    </div>
  )
}

/** Barre de filtres en GET (formulaire natif, sans JavaScript). */
export function FilterBar({ children, action }: { children: React.ReactNode; action: string }) {
  return (
    <form action={action} method="get" className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3 shadow-soft">
      {children}
    </form>
  )
}

export function FilterField({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="grid gap-1 text-xs font-medium text-muted-foreground">
      {label}
      {children}
    </label>
  )
}

/** Statut réel : une échéance passée vaut « expiré » même avant le passage de la tâche planifiée. */
export function effectiveStatus(status: string | null, periodEnd: string | null): string | null {
  if ((status === "actif" || status === "essai") && periodEnd && isPast(periodEnd)) return "expire"
  return status
}

export function subscriptionBadge(status: string | null) {
  if (!status) return <Badge variant="outline">Aucun</Badge>
  const variant = status === "actif" ? "success" : status === "essai" ? "minor" : status === "expire" ? "major" : "blocking"
  return <Badge variant={variant}>{SUBSCRIPTION_STATUS_LABELS[status] ?? status}</Badge>
}

