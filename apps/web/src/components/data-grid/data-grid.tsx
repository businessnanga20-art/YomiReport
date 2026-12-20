"use client"

import { type ColumnDef, flexRender, getCoreRowModel, useReactTable } from "@tanstack/react-table"
import { useVirtualizer } from "@tanstack/react-virtual"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CalendarIcon,
  FilterIcon,
  HashIcon,
  Loader2Icon,
  SearchIcon,
  ToggleLeftIcon,
  TypeIcon,
  XIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { formatNumber } from "@/lib/format"
import { cn } from "@/lib/utils"

export type GridColumnInfo = {
  name: string
  type?: string | null
  role?: string | null
  missingRate?: number | null
  histogram?: number[] | null
  sensitive?: boolean
}

type Filter = { column: string; op: string; value?: string }
type PageResponse = {
  columns: { name: string; type: string }[]
  rows: (string | number | boolean | null)[][]
  total: number
  offset: number
}

const BLOCK = 200
const ROW_HEIGHT = 32

const OPS: { value: string; label: string; needsValue: boolean }[] = [
  { value: "contains", label: "contient", needsValue: true },
  { value: "equals", label: "est égal à", needsValue: true },
  { value: "not_equals", label: "est différent de", needsValue: true },
  { value: "empty", label: "est vide", needsValue: false },
  { value: "not_empty", label: "n'est pas vide", needsValue: false },
  { value: "gt", label: "supérieur à", needsValue: true },
  { value: "lt", label: "inférieur à", needsValue: true },
]

function TypeGlyph({ type }: { type?: string | null }) {
  const cls = "size-3.5 shrink-0 text-muted-foreground"
  if (type === "entier" || type === "decimal") return <HashIcon className={cls} aria-label="Nombre" />
  if (type === "date") return <CalendarIcon className={cls} aria-label="Date" />
  if (type === "booleen") return <ToggleLeftIcon className={cls} aria-label="Oui/Non" />
  return <TypeIcon className={cls} aria-label="Texte" />
}

function MiniHistogram({ values }: { values: number[] }) {
  const max = Math.max(...values, 1)
  return (
    <div className="flex h-5 items-end gap-px" aria-hidden>
      {values.slice(0, 20).map((v, i) => (
        <span key={i} className="w-1 rounded-t-[1px] bg-brand-accent/60" style={{ height: `${Math.max(8, (v / max) * 100)}%` }} />
      ))}
    </div>
  )
}

function formatCell(value: unknown, type: string | undefined): string {
  if (value === null || value === undefined) return ""
  if (typeof value === "number") return type === "entier" ? formatNumber(value) : formatNumber(value, Number.isInteger(value) ? 0 : undefined)
  if (typeof value === "boolean") return value ? "Oui" : "Non"
  if (type === "date" && typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    const [y, m, d] = value.slice(0, 10).split("-")
    return `${d}/${m}/${y}${value.length > 10 ? " " + value.slice(11, 16) : ""}`
  }
  return String(value)
}

/**
 * Grille de données virtualisée : seules les lignes visibles sont rendues et
 * chargées par blocs depuis le moteur (tri, filtres et recherche côté moteur).
 */
export function DataGrid({
  datasetId,
  versionId,
  columns: columnInfo,
  rowIndices,
  highlightLabel,
  onClearHighlight,
}: {
  datasetId: string
  versionId: string
  columns: GridColumnInfo[]
  rowIndices?: number[] | null
  highlightLabel?: string
  onClearHighlight?: () => void
}) {
  const [total, setTotal] = useState<number | null>(null)
  const [types, setTypes] = useState<Record<string, string>>({})
  const [blocks, setBlocks] = useState<Record<number, PageResponse["rows"]>>({})
  const [sort, setSort] = useState<{ column: string; direction: "asc" | "desc" } | null>(null)
  const [search, setSearch] = useState("")
  const [debounced, setDebounced] = useState("")
  const [filters, setFilters] = useState<Filter[]>([])
  const [draft, setDraft] = useState<Filter | null>(null)
  const [error, setError] = useState<string | null>(null)
  const loading = useRef(new Set<number>())
  const generation = useRef(0)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  const queryKey = JSON.stringify({ versionId, sort, debounced, filters, rowIndices })

  const fetchBlock = useCallback(
    async (block: number, gen: number) => {
      if (loading.current.has(block)) return
      loading.current.add(block)
      try {
        const res = await fetch(`/api/donnees/${datasetId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            versionId,
            offset: block * BLOCK,
            limit: BLOCK,
            sort: sort?.column ?? null,
            direction: sort?.direction ?? "asc",
            search: debounced || null,
            filters: filters.map((f) => ({ column: f.column, op: f.op, value: f.value })),
            rowIndices: rowIndices ?? null,
          }),
        })
        const data = (await res.json()) as PageResponse & { error?: string }
        if (gen !== generation.current) return
        if (!res.ok) {
          setError(data.error ?? "Les données n'ont pas pu être chargées.")
          return
        }
        setError(null)
        setTotal(data.total)
        setTypes(Object.fromEntries(data.columns.map((c) => [c.name, c.type])))
        setBlocks((prev) => ({ ...prev, [block]: data.rows }))
      } catch {
        if (gen === generation.current) setError("Connexion interrompue. Réessayez.")
      } finally {
        loading.current.delete(block)
      }
    },
    [datasetId, versionId, sort, debounced, filters, rowIndices]
  )

  // Nouvelle requête (tri, filtre, recherche) : on repart de zéro.
  useEffect(() => {
    generation.current += 1
    loading.current.clear()
    setBlocks({})
    setTotal(null)
    scrollRef.current?.scrollTo({ top: 0 })
    void fetchBlock(0, generation.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey])

  const columns = useMemo<ColumnDef<number>[]>(
    () => [
      {
        id: "__row",
        header: "#",
        size: 72,
        cell: () => null,
      },
      ...columnInfo.map<ColumnDef<number>>((c) => ({
        id: c.name,
        header: c.name,
        size: Math.min(320, Math.max(120, c.name.length * 9 + 48)),
        cell: () => null,
      })),
    ],
    [columnInfo]
  )

  const indexes = useMemo(() => Array.from({ length: total ?? 0 }, (_, i) => i), [total])
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({ data: indexes, columns, getCoreRowModel: getCoreRowModel(), columnResizeMode: "onChange" })

  const virtualizer = useVirtualizer({
    count: total ?? 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 20,
  })
  const items = virtualizer.getVirtualItems()

  useEffect(() => {
    if (!items.length) return
    const first = Math.floor(items[0].index / BLOCK)
    const last = Math.floor(items[items.length - 1].index / BLOCK)
    for (let b = first; b <= last; b++) if (!blocks[b]) void fetchBlock(b, generation.current)
  }, [items, blocks, fetchBlock])

  const headerGroup = table.getHeaderGroups()[0]
  const totalWidth = table.getTotalSize()
  const infoByName = Object.fromEntries(columnInfo.map((c) => [c.name, c]))

  const toggleSort = (name: string) =>
    setSort((s) => (!s || s.column !== name ? { column: name, direction: "asc" } : s.direction === "asc" ? { column: name, direction: "desc" } : null))

  return (
    <div className="flex min-h-0 w-full max-w-full min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card shadow-soft">
      {/* Barre d'outils */}
      <div className="flex flex-wrap items-center gap-2 border-b p-2.5">
        <div className="relative w-full max-w-xs">
          <SearchIcon className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher dans toutes les colonnes…"
            aria-label="Rechercher dans les données"
            className="h-8 pl-8"
          />
        </div>
        {filters.map((f, i) => (
          <Badge key={i} variant="secondary" className="h-7 gap-1.5 pl-2.5 text-xs">
            <span className="font-medium">{f.column}</span> {OPS.find((o) => o.value === f.op)?.label} {f.value && <span>« {f.value} »</span>}
            <button type="button" aria-label="Retirer ce filtre" onClick={() => setFilters(filters.filter((_, j) => j !== i))}>
              <XIcon className="size-3" />
            </button>
          </Badge>
        ))}
        {draft ? (
          <form
            className="flex flex-wrap items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              setFilters([...filters, draft])
              setDraft(null)
            }}
          >
            <NativeSelect aria-label="Colonne" className="w-40" value={draft.column} onChange={(e) => setDraft({ ...draft, column: e.target.value })}>
              {columnInfo.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect aria-label="Condition" className="w-36" value={draft.op} onChange={(e) => setDraft({ ...draft, op: e.target.value })}>
              {OPS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </NativeSelect>
            {OPS.find((o) => o.value === draft.op)?.needsValue && (
              <Input aria-label="Valeur" className="h-8 w-32" value={draft.value ?? ""} onChange={(e) => setDraft({ ...draft, value: e.target.value })} autoFocus />
            )}
            <Button type="submit" size="sm">
              Appliquer
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}>
              Annuler
            </Button>
          </form>
        ) : (
          <Button variant="outline" size="sm" onClick={() => setDraft({ column: columnInfo[0]?.name ?? "", op: "contains", value: "" })}>
            <FilterIcon data-icon="inline-start" />
            Filtrer
          </Button>
        )}
        {rowIndices && (
          <Badge variant="major" className="h-7 gap-1.5 text-xs">
            {highlightLabel ?? "Lignes concernées"}
            {onClearHighlight && (
              <button type="button" aria-label="Afficher toutes les lignes" onClick={onClearHighlight}>
                <XIcon className="size-3" />
              </button>
            )}
          </Badge>
        )}
        <span className="ml-auto text-xs text-muted-foreground tabular-nums" aria-live="polite">
          {total === null ? "Chargement…" : `${formatNumber(total)} ligne${total > 1 ? "s" : ""}`}
        </span>
      </div>

      {error && <p className="border-b bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{error}</p>}

      {/* Grille */}
      <div ref={scrollRef} className="relative min-h-[420px] flex-1 overflow-auto" style={{ contain: "strict", height: "calc(100vh - 320px)" }} role="grid" aria-rowcount={total ?? undefined} aria-colcount={columnInfo.length}>
        <div style={{ width: totalWidth, minWidth: "100%" }}>
          <div className="sticky top-0 z-10 flex border-b bg-surface-2" role="row">
            {headerGroup.headers.map((header) => {
              const info = infoByName[header.id]
              const isRow = header.id === "__row"
              const sorted = sort?.column === header.id ? sort.direction : null
              return (
                <div
                  key={header.id}
                  role="columnheader"
                  aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                  className={cn("relative shrink-0 border-r px-2 py-1.5 text-left", isRow && "sticky left-0 z-20 bg-surface-2 text-right")}
                  style={{ width: header.getSize() }}
                >
                  {isRow ? (
                    <span className="font-mono text-[11px] text-muted-foreground">#</span>
                  ) : (
                    <button type="button" className="w-full text-left" onClick={() => toggleSort(header.id)} title="Trier">
                      <div className="flex items-center gap-1.5">
                        <TypeGlyph type={types[header.id] ?? info?.type} />
                        <span className="truncate text-[13px] font-semibold">{flexRender(header.column.columnDef.header, header.getContext())}</span>
                        {sorted === "asc" && <ArrowUpIcon className="size-3 shrink-0 text-primary" />}
                        {sorted === "desc" && <ArrowDownIcon className="size-3 shrink-0 text-primary" />}
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        {info?.role && info.role !== "autre" && (
                          <span className="truncate rounded bg-brand-accent/10 px-1 text-[10.5px] text-brand-accent">{info.role.replace(/_/g, " ")}</span>
                        )}
                        {info?.histogram?.length ? <MiniHistogram values={info.histogram} /> : null}
                        {typeof info?.missingRate === "number" && (
                          <span className={cn("ml-auto text-[10.5px] tabular-nums", info.missingRate > 0.2 ? "text-severity-major" : "text-muted-foreground")} title="Taux de valeurs manquantes">
                            {Math.round(info.missingRate * 100)} % vides
                          </span>
                        )}
                      </div>
                    </button>
                  )}
                  {!isRow && (
                    <div
                      onMouseDown={header.getResizeHandler()}
                      onTouchStart={header.getResizeHandler()}
                      className="absolute top-0 right-0 h-full w-1 cursor-col-resize hover:bg-primary/40"
                      aria-hidden
                    />
                  )}
                </div>
              )
            })}
          </div>

          <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
            {items.map((item) => {
              const block = blocks[Math.floor(item.index / BLOCK)]
              const row = block?.[item.index % BLOCK]
              return (
                <div
                  key={item.key}
                  role="row"
                  aria-rowindex={item.index + 1}
                  className="absolute left-0 flex border-b text-[13px] hover:bg-muted/40"
                  style={{ top: item.start, height: ROW_HEIGHT, width: totalWidth, minWidth: "100%" }}
                >
                  {headerGroup.headers.map((header, ci) => {
                    const isRow = header.id === "__row"
                    const value = row ? (isRow ? row[0] : row[ci]) : undefined
                    return (
                      <div
                        key={header.id}
                        role="gridcell"
                        className={cn(
                          "shrink-0 truncate border-r px-2 leading-[31px]",
                          isRow && "sticky left-0 z-[1] bg-card text-right font-mono text-[11px] leading-[31px] text-muted-foreground",
                          !isRow && (types[header.id] === "entier" || types[header.id] === "decimal") && "text-right tabular-nums"
                        )}
                        style={{ width: header.getSize() }}
                        title={!isRow && value !== null && value !== undefined ? String(value) : undefined}
                      >
                        {!row ? (
                          <span className="inline-block h-3 w-3/4 animate-pulse rounded bg-muted align-middle" />
                        ) : isRow ? (
                          (value as number) + 1
                        ) : value === null || value === "" ? (
                          <span className="text-muted-foreground/40">—</span>
                        ) : (
                          formatCell(value, types[header.id])
                        )}
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>
          {total === 0 && (
            <p className="py-16 text-center text-sm text-muted-foreground">Aucune ligne ne correspond à ces critères.</p>
          )}
        </div>
        {total === null && !error && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader2Icon className="size-5 animate-spin text-muted-foreground" />
          </div>
        )}
      </div>
    </div>
  )
}
