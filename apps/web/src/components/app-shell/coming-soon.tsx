import type { LucideIcon } from "lucide-react"

import { PageHeader } from "@/components/app-shell/app-shell"
import { EmptyState } from "@/components/ui/empty-state"

export function ComingSoon({
  title,
  description,
  icon,
  phase,
}: {
  title: string
  description: string
  icon: LucideIcon
  phase: number
}) {
  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-8">
      <PageHeader title={title} description={description} />
      <EmptyState
        icon={icon}
        title="Bientôt disponible"
        description={`Cette section sera construite en phase ${phase} du projet.`}
      />
    </div>
  )
}
