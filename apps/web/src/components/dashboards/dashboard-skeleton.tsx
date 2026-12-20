import { Skeleton } from "@/components/ui/skeleton"

/** Squelette d'un tableau de bord pendant le calcul des éléments. */
export function DashboardSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Chargement du tableau de bord">
      <Skeleton className="h-4 w-32" />
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-7 w-64 max-w-full" />
        <div className="flex gap-2">
          <Skeleton className="h-9 w-28" />
          <Skeleton className="h-9 w-28" />
        </div>
      </div>
      <Skeleton className="h-14 rounded-xl" />
      <div className="grid grid-cols-12 gap-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="col-span-6 h-35 rounded-xl md:col-span-3" />
        ))}
        <Skeleton className="col-span-12 h-74 rounded-xl md:col-span-6" />
        <Skeleton className="col-span-12 h-74 rounded-xl md:col-span-6" />
      </div>
    </div>
  )
}
