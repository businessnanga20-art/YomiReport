"use client"

import { usePathname, useRouter } from "next/navigation"
import { DatabaseIcon } from "lucide-react"

import { NativeSelect } from "@/components/ui/native-select"

/** Choix du jeu de données affiché (paramètre ?jeu=). */
export function DatasetPicker({ datasets, current }: { datasets: { id: string; name: string }[]; current: string }) {
  const router = useRouter()
  const pathname = usePathname()
  if (datasets.length < 2) {
    return (
      <span className="inline-flex min-w-0 items-center gap-2 text-sm font-medium">
        <DatabaseIcon className="size-4 shrink-0 text-brand-accent" aria-hidden />
        <span className="truncate">{datasets[0]?.name}</span>
      </span>
    )
  }
  return (
    <NativeSelect
      aria-label="Jeu de données"
      className="w-72 max-w-full [&_select]:h-9"
      value={current}
      onChange={(e) => router.push(`${pathname}?jeu=${e.target.value}`)}
    >
      {datasets.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
    </NativeSelect>
  )
}
