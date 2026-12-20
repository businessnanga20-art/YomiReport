import { Skeleton } from "@/components/ui/skeleton"

/** Squelette de l'espace connecté, affiché pendant la lecture de la session. */
export function AppShellSkeleton() {
  return (
    <div className="flex min-h-screen flex-1" aria-busy aria-label="Chargement de votre espace">
      <aside className="hidden w-[248px] shrink-0 border-r border-sidebar-border bg-sidebar p-3 lg:block">
        <Skeleton className="mb-4 h-8 w-32" />
        <Skeleton className="mb-6 h-10 w-full" />
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      </aside>
      <div className="flex flex-1 flex-col">
        <div className="flex h-14 items-center gap-3 border-b px-5">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="ml-auto h-8 w-28" />
        </div>
        <PageSkeleton />
      </div>
    </div>
  )
}

export function PageSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8 sm:px-8" aria-busy aria-label="Chargement">
      <div className="space-y-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: rows * 3 }).map((_, i) => (
          <Skeleton key={i} className="h-32 rounded-xl" />
        ))}
      </div>
    </div>
  )
}
