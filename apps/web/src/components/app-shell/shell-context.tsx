"use client"

import { createContext, use } from "react"

import type { Role } from "@/lib/auth"

export type ShellSession = {
  user: { fullName: string | null; email: string; isSuperAdmin: boolean }
  org: {
    id: string
    name: string
    logoUrl: string | null
    planName: string | null
    subscriptionStatus: "essai" | "actif" | "expire" | "suspendu" | null
    periodEnd: string | null
  }
  orgs: { id: string; name: string; logoUrl: string | null; role: Role }[]
  role: Role
}

const ShellContext = createContext<ShellSession | null>(null)

export function ShellProvider({ value, children }: { value: ShellSession; children: React.ReactNode }) {
  return <ShellContext value={value}>{children}</ShellContext>
}

/** Session courante (utilisateur, organisation, rôle) côté navigateur. Affichage seulement : les droits sont vérifiés côté serveur. */
export function useShell(): ShellSession {
  const value = use(ShellContext)
  if (!value) throw new Error("useShell doit être utilisé dans ShellProvider")
  return value
}

export function initials(text: string | null | undefined): string {
  const words = (text ?? "").trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return "?"
  return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : (words[0][1] ?? ""))).toUpperCase()
}
