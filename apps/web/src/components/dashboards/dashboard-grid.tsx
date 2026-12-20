"use client"

import { useState } from "react"

import { type WidgetPatch, WidgetCard } from "./widget-card"
import type { WidgetOutcome, WidgetRecord } from "./types"

/** Grille de 12 colonnes (une colonne sur téléphone) ; glisser-déposer en mode édition. */
export function DashboardGrid({
  widgets,
  results,
  loading,
  editing,
  onChange,
  onRemove,
  onReorder,
}: {
  widgets: WidgetRecord[]
  results: Record<string, WidgetOutcome>
  loading?: boolean
  editing?: boolean
  onChange?: (id: string, patch: WidgetPatch) => void
  onRemove?: (id: string) => void
  onReorder?: (fromId: string, toIndex: number) => void
}) {
  const [dragId, setDragId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)

  return (
    <div className="grid grid-cols-12 gap-4">
      {widgets.map((w, index) => (
        <WidgetCard
          key={w.id}
          widget={w}
          outcome={results[w.id]}
          loading={loading}
          editing={editing}
          isFirst={index === 0}
          isLast={index === widgets.length - 1}
          onChange={onChange ? (patch) => onChange(w.id, patch) : undefined}
          onRemove={onRemove ? () => onRemove(w.id) : undefined}
          onMove={onReorder ? (dir) => onReorder(w.id, index + dir) : undefined}
          drag={
            editing && onReorder
              ? {
                  over: overId === w.id && dragId !== w.id,
                  onDragStart: (e) => {
                    e.dataTransfer.effectAllowed = "move"
                    e.dataTransfer.setData("text/plain", w.id)
                    setDragId(w.id)
                  },
                  onDragOver: (e) => {
                    if (!dragId) return
                    e.preventDefault()
                    e.dataTransfer.dropEffect = "move"
                    if (overId !== w.id) setOverId(w.id)
                  },
                  onDrop: (e) => {
                    e.preventDefault()
                    if (dragId && dragId !== w.id) onReorder(dragId, index)
                    setDragId(null)
                    setOverId(null)
                  },
                  onDragEnd: () => {
                    setDragId(null)
                    setOverId(null)
                  },
                }
              : undefined
          }
        />
      ))}
    </div>
  )
}
