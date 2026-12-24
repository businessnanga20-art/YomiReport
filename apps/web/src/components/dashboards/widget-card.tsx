"use client"

import { useRef, useState } from "react"
import type EChartsReactCore from "echarts-for-react/lib/core"
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  DownloadIcon,
  FileSpreadsheetIcon,
  GripVerticalIcon,
  ImageIcon,
  MoreHorizontalIcon,
  TargetIcon,
  Trash2Icon,
} from "lucide-react"
import { toast } from "sonner"

import { AnalysisChart } from "@/components/analysis/analysis-chart"
import { canDraw, chartGroups, resolveChart } from "@/components/analysis/chart-catalog"
import type { ChartType } from "@/components/analysis/types"
import { formatTarget } from "@/components/indicators/format"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { cn } from "@/lib/utils"
import { downloadCsv, downloadDataUrl, fileSlug } from "./export"
import { type WidgetOutcome, type WidgetRecord, widgetHeight } from "./types"

const NON_ECHARTS = new Set<ChartType>(["kpi", "table", "pivot"])

export const WIDTHS = [
  { value: 3, label: "1/4" },
  { value: 4, label: "1/3" },
  { value: 6, label: "1/2" },
  { value: 8, label: "2/3" },
  { value: 9, label: "3/4" },
  { value: 12, label: "Pleine largeur" },
]
export const HEIGHTS = [
  { value: 1, label: "Compacte" },
  { value: 2, label: "Normale" },
  { value: 3, label: "Grande" },
  { value: 4, label: "Très grande" },
]

export type WidgetPatch = { title?: string; type?: ChartType; w?: number; h?: number }

export function WidgetCard({
  widget,
  outcome,
  loading,
  editing,
  onChange,
  onRemove,
  onMove,
  isFirst,
  isLast,
  drag,
}: {
  widget: WidgetRecord
  outcome?: WidgetOutcome
  loading?: boolean
  editing?: boolean
  onChange?: (patch: WidgetPatch) => void
  onRemove?: () => void
  onMove?: (dir: -1 | 1) => void
  isFirst?: boolean
  isLast?: boolean
  drag?: {
    over: boolean
    onDragStart: (e: React.DragEvent) => void
    onDragOver: (e: React.DragEvent) => void
    onDrop: (e: React.DragEvent) => void
    onDragEnd: () => void
  }
}) {
  const chartRef = useRef<EChartsReactCore>(null)
  const [title, setTitle] = useState(widget.config.title)
  const { w, h } = widget.position
  const total = widgetHeight(h)
  const chartHeight = Math.max(60, total - 64)
  const result = outcome?.ok ? outcome.result : null
  const shown = result ? resolveChart(result, widget.type) : widget.type
  const canPng = Boolean(result) && !NON_ECHARTS.has(shown) && (result?.rows.length ?? 0) > 0

  function exportPng() {
    const instance = chartRef.current?.getEchartsInstance()
    if (!instance) {
      toast.error("Le graphique n'est pas encore affiché.")
      return
    }
    const bg = getComputedStyle(document.body).backgroundColor || "#ffffff"
    downloadDataUrl(instance.getDataURL({ type: "png", pixelRatio: 2, backgroundColor: bg }), `${fileSlug(widget.config.title)}.png`)
  }

  return (
    <article
      aria-label={widget.config.title}
      draggable={editing && Boolean(drag)}
      onDragStart={drag?.onDragStart}
      onDragOver={drag?.onDragOver}
      onDrop={drag?.onDrop}
      onDragEnd={drag?.onDragEnd}
      style={{ "--w": w, height: editing ? undefined : total, minHeight: total } as React.CSSProperties}
      className={cn(
        "flex min-w-0 flex-col rounded-xl border bg-card p-4 shadow-soft transition-[border-color,box-shadow,opacity] duration-150",
        w <= 3 ? "col-span-6" : "col-span-12",
        "md:col-span-(--w)",
        editing && "border-dashed",
        drag?.over && "border-primary ring-2 ring-primary/20"
      )}
    >
      <header className="flex items-center gap-2">
        {editing && drag && <GripVerticalIcon className="size-4 shrink-0 cursor-grab text-muted-foreground" aria-hidden />}
        {editing ? (
          <Input
            aria-label="Titre de l'élément"
            className="h-7 text-sm font-medium"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => title.trim() && title !== widget.config.title && onChange?.({ title: title.trim() })}
          />
        ) : (
          <h3 className="min-w-0 flex-1 truncate text-sm font-medium" title={widget.config.title}>
            {widget.config.title}
          </h3>
        )}
        {result && (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" className="shrink-0" aria-label={`Exporter « ${widget.config.title} »`} />}>
              {editing ? <DownloadIcon /> : <MoreHorizontalIcon />}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onClick={exportPng} disabled={!canPng}>
                <ImageIcon />
                Exporter en image (PNG)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => downloadCsv(result, widget.config.title)}>
                <FileSpreadsheetIcon />
                Exporter les données (CSV)
              </DropdownMenuItem>
              {editing && onRemove && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={onRemove}>
                    <Trash2Icon />
                    Retirer l&apos;élément
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>

      <div className={cn("relative mt-2 min-h-0 flex-1 transition-opacity", loading && "opacity-50")} style={{ minHeight: editing ? chartHeight : undefined }}>
        {!outcome ? (
          <div className="h-full min-h-14 animate-pulse rounded-lg bg-muted" aria-busy="true" />
        ) : !outcome.ok ? (
          <p className="flex items-start gap-2 text-sm text-severity-blocking">
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{outcome.error}</span>
          </p>
        ) : shown === "table" || shown === "pivot" ? (
          <div className="overflow-auto" style={{ maxHeight: chartHeight }}>
            <AnalysisChart result={outcome.result} chart={shown} format={widget.config.format} unit={widget.config.unit} />
          </div>
        ) : shown === "kpi" ? (
          <div className="flex h-full flex-col justify-center">
            <AnalysisChart result={outcome.result} chart="kpi" format={widget.config.format} unit={widget.config.unit} />
            {widget.config.target != null && (
              <p className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
                <TargetIcon className="size-3.5" aria-hidden />
                Cible : {formatTarget(widget.config.target, widget.config.format, widget.config.unit)}
              </p>
            )}
          </div>
        ) : (
          <AnalysisChart ref={chartRef} result={outcome.result} chart={shown} height={chartHeight} format={widget.config.format} unit={widget.config.unit} ariaLabel={widget.config.title} />
        )}
      </div>

      {editing && onChange && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t pt-3">
          <NativeSelect aria-label="Type d'affichage" className="w-36 [&_select]:h-7 [&_select]:text-xs" value={widget.type} onChange={(e) => onChange({ type: e.target.value as ChartType })}>
            <option value="auto">Automatique</option>
            {chartGroups().map((g) => (
              <optgroup key={g.group} label={g.group}>
                {g.options.map((c) => (
                  <option key={c.value} value={c.value} disabled={result ? !canDraw(result, c.value) : false}>
                    {c.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </NativeSelect>
          <NativeSelect aria-label="Largeur" className="w-32 [&_select]:h-7 [&_select]:text-xs" value={w} onChange={(e) => onChange({ w: Number(e.target.value) })}>
            {WIDTHS.map((o) => (
              <option key={o.value} value={o.value}>
                Largeur {o.label}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect aria-label="Hauteur" className="w-32 [&_select]:h-7 [&_select]:text-xs" value={h} onChange={(e) => onChange({ h: Number(e.target.value) })}>
            {HEIGHTS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </NativeSelect>
          <div className="ml-auto flex items-center gap-1">
            <Button type="button" variant="ghost" size="icon-xs" onClick={() => onMove?.(-1)} disabled={isFirst} aria-label="Déplacer avant">
              <ArrowLeftIcon />
            </Button>
            <Button type="button" variant="ghost" size="icon-xs" onClick={() => onMove?.(1)} disabled={isLast} aria-label="Déplacer après">
              <ArrowRightIcon />
            </Button>
            {onRemove && (
              <Button type="button" variant="ghost" size="icon-xs" className="text-destructive hover:text-destructive" onClick={onRemove} aria-label="Retirer l'élément">
                <Trash2Icon />
              </Button>
            )}
          </div>
        </div>
      )}
    </article>
  )
}
