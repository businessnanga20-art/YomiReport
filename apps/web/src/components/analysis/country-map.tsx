"use client"

import { forwardRef, useEffect, useMemo, useState } from "react"
import ReactECharts from "echarts-for-react"
import type EChartsReactCore from "echarts-for-react/lib/core"
import { registerMap } from "echarts"

import { cn } from "@/lib/utils"
import { useChartTheme } from "./analysis-chart"
import { type ValueFormat, adaptPalette, buildOption, formatValue, measuresOf, num, shortValue } from "./chart-options"
import { usePalette } from "./palette"
import type { AnalysisResult } from "./types"

type Position = [number, number]
type World = { features: { properties: { name: string; alias: string[] }; geometry: { coordinates: unknown } }[] }

const clean = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "")

/** Écritures courantes absentes du fond de carte. */
const ALIASES: Record<string, string> = {
  rdc: "Congo-Kinshasa", republiquedemocratiqueducongo: "Congo-Kinshasa", congokinshasa: "Congo-Kinshasa", congobrazzaville: "Congo-Brazzaville", congo: "Congo-Brazzaville",
  republiqueducongo: "Congo-Brazzaville", guineeconakry: "Guinée", guineabissau: "Guinée-Bissau", usa: "États-Unis", etatsunisdamerique: "États-Unis", angleterre: "Royaume-Uni", grandebretagne: "Royaume-Uni",
}

let world: Promise<World> | null = null
function loadWorld() {
  world ??= fetch("/maps/monde.json")
    .then((r) => {
      if (!r.ok) throw new Error("carte")
      return r.json() as Promise<World>
    })
    .then((geo) => {
      registerMap("monde", geo as never)
      return geo
    })
    .catch((e) => {
      world = null
      throw e
    })
  return world
}

function bounds(coordinates: unknown, box: [number, number, number, number]) {
  const c = coordinates as unknown[]
  if (typeof c[0] === "number") {
    const [x, y] = c as Position
    box[0] = Math.min(box[0], x)
    box[1] = Math.max(box[1], y)
    box[2] = Math.max(box[2], x)
    box[3] = Math.min(box[3], y)
  } else for (const part of c) bounds(part, box)
}

/** Carte des pays teintée selon la valeur ; barres horizontales si les lieux ne sont pas des pays. */
export const CountryMap = forwardRef<EChartsReactCore, { result: AnalysisResult; height: number; className?: string; unit?: string | null; format?: ValueFormat; ariaLabel?: string }>(
  function CountryMap({ result, height, className, unit, format, ariaLabel }, ref) {
    const [geo, setGeo] = useState<World | "error" | null>(null)
    const palette = usePalette()
    const theme = useChartTheme()
    const colors = useMemo(() => adaptPalette(palette, theme), [palette, theme])
    useEffect(() => {
      let alive = true
      loadWorld().then(
        (g) => alive && setGeo(g),
        () => alive && setGeo("error")
      )
      return () => {
        alive = false
      }
    }, [])

    const { option, note } = useMemo(() => {
      if (!geo) return { option: null, note: null }
      const dim = result.columns.find((c) => c.role === "dimension")
      const mea = measuresOf(result)[0]
      const index = new Map<string, string>()
      if (geo !== "error") for (const f of geo.features) for (const n of [f.properties.name, ...f.properties.alias]) index.set(clean(n), f.properties.name)
      const places = result.rows.map((r) => {
        const key = clean(String(dim ? r[dim.key] ?? "" : ""))
        return { place: ALIASES[key] ?? index.get(key), value: mea ? num(r[mea.key]) : null }
      })
      const data = places.filter((p) => p.place && p.value !== null).map((p) => ({ name: p.place as string, value: p.value as number }))
      if (geo === "error" || data.length < Math.max(1, result.rows.length / 2)) {
        return {
          option: buildOption({ result, chart: "horizontal_bar", colors, theme, unit, format }),
          note: geo === "error" ? "Le fond de carte n'a pas pu être chargé : affichage en barres." : "Ces lieux ne sont pas des pays : affichage en barres.",
        }
      }
      const names = new Set(data.map((x) => x.name))
      const box: [number, number, number, number] = [180, -90, -180, 90]
      for (const f of geo.features) if (names.has(f.properties.name)) bounds(f.geometry.coordinates, box)
      const pad = Math.max(3, (box[2] - box[0]) * 0.12)
      const values = data.map((x) => x.value)
      return {
        option: {
          textStyle: { fontFamily: theme.font },
          tooltip: {
            trigger: "item",
            confine: true,
            backgroundColor: theme.surface,
            borderColor: theme.grid,
            textStyle: { color: theme.ink, fontSize: 12 },
            formatter: (p: { name: string; value: number }) => `${p.name}<br/><b>${Number.isFinite(p.value) ? formatValue(p.value, mea, format, unit) : "Pas de donnée"}</b>`,
          },
          visualMap: {
            min: Math.min(...values, 0),
            max: Math.max(...values) || 1,
            orient: "horizontal",
            left: 0,
            bottom: 0,
            itemWidth: 10,
            itemHeight: 90,
            text: [shortValue(Math.max(...values), mea), shortValue(Math.min(...values, 0), mea)],
            textStyle: { color: theme.muted, fontSize: 11 },
            inRange: { color: [`${colors[0]}26`, colors[0]] },
          },
          series: [
            {
              type: "map",
              map: "monde",
              roam: false,
              boundingCoords: [[box[0] - pad, Math.min(85, box[1] + pad)], [box[2] + pad, Math.max(-60, box[3] - pad)]],
              itemStyle: { areaColor: theme.grid, borderColor: theme.surface, borderWidth: 1 },
              emphasis: { label: { show: false }, itemStyle: { areaColor: colors[2] } },
              select: { disabled: true },
              label: { show: false },
              data,
            },
          ],
        },
        note: data.length < result.rows.length ? `${result.rows.length - data.length} lieu(x) non reconnu(s) sur la carte.` : null,
      }
    }, [geo, result, colors, theme, unit, format])

    if (!option) return <div className={cn("animate-pulse rounded-lg bg-muted", className)} style={{ height }} aria-busy="true" />
    return (
      <div role="img" aria-label={ariaLabel ?? result.title ?? "Carte"} className={className}>
        <ReactECharts ref={ref} option={option} style={{ height: note ? height - 20 : height, width: "100%" }} notMerge lazyUpdate />
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </div>
    )
  }
)
