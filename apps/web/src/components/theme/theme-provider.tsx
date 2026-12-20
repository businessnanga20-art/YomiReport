"use client"

import * as React from "react"

import { useLocalValue } from "@/lib/local-store"

export type Theme = "light" | "dark" | "system"
type ResolvedTheme = "light" | "dark"

const STORAGE_KEY = "yomireport-theme"
const DARK_QUERY = "(prefers-color-scheme: dark)"

/**
 * Script exécuté dans <head> avant le premier affichage : applique le thème
 * mémorisé (ou celui du système) pour éviter tout flash de couleur.
 */
export const themeInitScript = `(function(){try{var t=localStorage.getItem("${STORAGE_KEY}")||"system";var d=t==="dark"||(t==="system"&&matchMedia("${DARK_QUERY}").matches);var r=document.documentElement;r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light"}catch(e){}})()`

type ThemeContextValue = {
  theme: Theme
  resolvedTheme: ResolvedTheme
  setTheme: (theme: Theme) => void
}

const ThemeContext = React.createContext<ThemeContextValue | null>(null)

function subscribeSystem(cb: () => void) {
  const media = window.matchMedia(DARK_QUERY)
  media.addEventListener("change", cb)
  return () => media.removeEventListener("change", cb)
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useLocalValue<Theme>(STORAGE_KEY, "system")
  const systemDark = React.useSyncExternalStore(
    subscribeSystem,
    () => window.matchMedia(DARK_QUERY).matches,
    () => false
  )
  const resolvedTheme: ResolvedTheme =
    theme === "system" ? (systemDark ? "dark" : "light") : theme

  // Synchronise la classe du document avec l'état React.
  React.useEffect(() => {
    const root = document.documentElement
    root.classList.add("[&_*]:!transition-none")
    root.classList.toggle("dark", resolvedTheme === "dark")
    root.style.colorScheme = resolvedTheme
    const frame = requestAnimationFrame(() => root.classList.remove("[&_*]:!transition-none"))
    return () => cancelAnimationFrame(frame)
  }, [resolvedTheme])

  const value = React.useMemo(
    () => ({ theme, resolvedTheme, setTheme }),
    [theme, resolvedTheme, setTheme]
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const ctx = React.useContext(ThemeContext)
  if (!ctx) throw new Error("useTheme doit être utilisé dans <ThemeProvider>.")
  return ctx
}
