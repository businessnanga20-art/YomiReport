"use client"

import { useRouter } from "next/navigation"
import { useEffect } from "react"

/** Rafraîchit la page à intervalle régulier tant qu'un traitement est en cours. */
export function AutoRefresh({ intervalMs = 5000 }: { intervalMs?: number }) {
  const router = useRouter()
  useEffect(() => {
    const t = setInterval(() => router.refresh(), intervalMs)
    return () => clearInterval(t)
  }, [router, intervalMs])
  return null
}
