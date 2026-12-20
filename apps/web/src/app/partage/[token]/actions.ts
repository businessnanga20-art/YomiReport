"use server"

import { cookies } from "next/headers"
import { redirect } from "next/navigation"

import { SHARE_COOKIE, TOKEN_PATTERN, findActiveLink, unlockValue, verifyPassword } from "@/lib/share"

export type UnlockState = { error?: string } | null

/** Vérifie le mot de passe d'un lien de partage et pose un cookie limité à ce lien. */
export async function unlockShareAction(token: string, _prev: UnlockState, formData: FormData): Promise<UnlockState> {
  if (!TOKEN_PATTERN.test(token)) return { error: "Ce lien de partage n'est pas valide." }
  const password = String(formData.get("password") ?? "")
  const link = await findActiveLink(token)
  if (!link) return { error: "Ce lien de partage n'est plus valide." }
  if (link.password_hash) {
    if (!password) return { error: "Saisissez le mot de passe communiqué avec le lien." }
    const ok = await verifyPassword(password.slice(0, 200), link.password_hash).catch(() => false)
    if (!ok) {
      // Ralentit les essais successifs.
      await new Promise((r) => setTimeout(r, 600))
      return { error: "Mot de passe incorrect." }
    }
    const remaining = link.expires_at ? Math.floor((new Date(link.expires_at).getTime() - Date.now()) / 1000) : Infinity
    ;(await cookies()).set(SHARE_COOKIE, unlockValue(link.id, link.password_hash), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: `/partage/${token}`,
      maxAge: Math.max(60, Math.min(12 * 60 * 60, remaining)),
    })
  }
  redirect(`/partage/${token}`)
}
