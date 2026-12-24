"use client"

import { createContext, use, useMemo } from "react"

export const DEFAULT_PALETTE = ["#4338CA", "#0D9488", "#D97706", "#DB2777", "#2563EB", "#65A30D", "#7C3AED", "#475569"]

const PaletteContext = createContext<string[]>(DEFAULT_PALETTE)

/** Couleurs de l'organisation, complétées par celles de YomiReport s'il en manque. */
export function PaletteProvider({ colors, children }: { colors: string[]; children: React.ReactNode }) {
  const key = colors.join(",").toUpperCase()
  const value = useMemo(() => {
    const own = key ? key.split(",") : []
    return own.length ? [...own, ...DEFAULT_PALETTE.filter((c) => !own.includes(c))].slice(0, 8) : DEFAULT_PALETTE
  }, [key])
  return <PaletteContext value={value}>{children}</PaletteContext>
}

export function usePalette() {
  return use(PaletteContext)
}
