"use client"

import { useCallback, useSyncExternalStore } from "react"

/** Petit magasin réactif adossé à localStorage, synchronisé entre composants et onglets. */
const listeners = new Set<() => void>()

function notify() {
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener("storage", listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener("storage", listener)
  }
}

export function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {}
  notify()
}

/** Valeur persistée ; `fallback` est utilisé côté serveur et si rien n'est enregistré. */
export function useLocalValue<T extends string>(key: string, fallback: T) {
  const value = useSyncExternalStore(
    subscribe,
    () => (readLocal(key) as T | null) ?? fallback,
    () => fallback
  )
  const set = useCallback((next: T) => writeLocal(key, next), [key])
  return [value, set] as const
}
