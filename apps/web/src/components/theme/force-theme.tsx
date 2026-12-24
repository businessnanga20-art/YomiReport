"use client"

import { useEffect } from "react"

/** Impose le fond clair ou sombre choisi par l'auteur d'une intégration, sans modifier le réglage du visiteur. */
export function ForceTheme({ dark }: { dark: boolean }) {
  useEffect(() => {
    // Après la synchronisation du fournisseur de thème, dont l'effet passe en dernier.
    const timer = setTimeout(() => {
      document.documentElement.classList.toggle("dark", dark)
      document.documentElement.style.colorScheme = dark ? "dark" : "light"
    })
    return () => clearTimeout(timer)
  }, [dark])
  return null
}
