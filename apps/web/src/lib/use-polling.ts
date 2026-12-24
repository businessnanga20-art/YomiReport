"use client"

import { useEffect, useState } from "react"

/** Compteur qui avance à intervalle régulier tant que l'onglet est visible, et dès qu'il le redevient. */
export function usePolling(ms: number): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const next = () => document.visibilityState === "visible" && setTick((t) => t + 1)
    const timer = setInterval(next, ms)
    document.addEventListener("visibilitychange", next)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", next)
    }
  }, [ms])
  return tick
}
