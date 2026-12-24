"use client"

import { useRouter } from "next/navigation"
import { useTransition } from "react"

import { NativeSelect } from "@/components/ui/native-select"

export function DatasetPicker({ projectId, datasets, value }: { projectId: string; datasets: { id: string; name: string }[]; value: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <NativeSelect
      aria-label="Jeu de données analysé"
      value={value}
      disabled={pending}
      onChange={(e) => start(() => router.push(`/projets/${projectId}/decouvertes?jeu=${e.target.value}`))}
    >
      {datasets.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
    </NativeSelect>
  )
}
