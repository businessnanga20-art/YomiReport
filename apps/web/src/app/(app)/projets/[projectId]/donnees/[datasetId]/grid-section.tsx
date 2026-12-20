"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"

import { DataGrid, type GridColumnInfo } from "@/components/data-grid/data-grid"

export function GridSection(props: {
  datasetId: string
  versionId: string
  columns: GridColumnInfo[]
  rowIndices: number[] | null
  highlightLabel?: string
}) {
  const router = useRouter()
  const pathname = usePathname()
  const search = useSearchParams()
  return (
    <DataGrid
      {...props}
      onClearHighlight={() => {
        const next = new URLSearchParams(search.toString())
        next.delete("anomalie")
        router.replace(`${pathname}${next.size ? `?${next}` : ""}`)
      }}
    />
  )
}
