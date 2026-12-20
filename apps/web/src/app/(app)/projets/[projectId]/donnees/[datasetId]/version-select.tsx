"use client"

import { usePathname, useRouter } from "next/navigation"

import { NativeSelect } from "@/components/ui/native-select"

export function VersionSelect({ versions, current }: { versions: { id: string; label: string }[]; current: string }) {
  const router = useRouter()
  const pathname = usePathname()
  if (versions.length < 2) return null
  return (
    <NativeSelect
      aria-label="Version des données"
      className="w-64 [&_select]:h-9"
      value={current}
      onChange={(e) => router.push(`${pathname}?version=${e.target.value}`)}
    >
      {versions.map((v) => (
        <option key={v.id} value={v.id}>
          {v.label}
        </option>
      ))}
    </NativeSelect>
  )
}
