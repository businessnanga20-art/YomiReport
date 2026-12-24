import "server-only"

import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto"
import { cookies } from "next/headers"

import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Liens de partage en lecture seule (section 7.4) : mot de passe haché (scrypt + sel),
 * résolution du jeton côté serveur avec le client service_role, cookie de déverrouillage
 * limité au chemin `/partage/<jeton>`.
 */

export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/
export const SHARE_COOKIE = "yomi_partage"
const KEY_LENGTH = 32
const COST = { N: 16384, r: 8, p: 1 }

function scryptAsync(password: string, salt: Buffer, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, keylen, { ...COST, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key)))
  })
}

/** Format stocké : scrypt$N$r$p$sel(base64)$empreinte(base64). */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await scryptAsync(password, salt, KEY_LENGTH)
  return ["scrypt", COST.N, COST.r, COST.p, salt.toString("base64"), key.toString("base64")].join("$")
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$")
  if (parts.length !== 6 || parts[0] !== "scrypt") return false
  const salt = Buffer.from(parts[4], "base64")
  const expected = Buffer.from(parts[5], "base64")
  if (!salt.length || !expected.length) return false
  const key = await scryptAsync(password, salt, expected.length)
  return key.length === expected.length && timingSafeEqual(key, expected)
}

function secret(): string {
  const s = process.env.SHARE_SECRET || process.env.ENGINE_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!s) throw new Error("Le partage n'est pas configuré.")
  return s
}

/** Valeur du cookie de déverrouillage : liée au lien ET à son mot de passe courant. */
export function unlockValue(linkId: string, passwordHash: string): string {
  return createHmac("sha256", secret()).update(`partage:${linkId}:${passwordHash}`).digest("hex")
}

export type ShareLink = {
  id: string
  organization_id: string
  target_type: "dashboard" | "report" | "story"
  target_id: string
  token: string
  expires_at: string | null
  password_hash: string | null
  revoked: boolean
  embed: boolean
  embed_sites: string[]
  embed_theme: string
}

export type ShareResolution =
  | { state: "invalid" }
  | { state: "locked"; link: ShareLink; organizationName: string }
  | { state: "ok"; link: ShareLink; organizationName: string; brandPalette: string[]; brandColor: string | null; logoUrl: string | null }

export function isExpired(expiresAt: string | null): boolean {
  return Boolean(expiresAt && new Date(expiresAt).getTime() <= Date.now())
}

/** Lien actif (non révoqué, non expiré) correspondant au jeton, sinon null. */
export async function findActiveLink(token: string): Promise<ShareLink | null> {
  if (!TOKEN_PATTERN.test(token)) return null
  const admin = createAdminClient()
  const { data } = await admin
    .from("share_links")
    .select("id, organization_id, target_type, target_id, token, expires_at, password_hash, revoked, embed, embed_sites, embed_theme")
    .eq("token", token)
    .maybeSingle()
  if (!data || data.revoked) return null
  if (isExpired(data.expires_at)) return null
  if (!["dashboard", "report", "story"].includes(data.target_type)) return null
  return data as ShareLink
}

/** Le visiteur a-t-il déverrouillé ce lien (ou le lien n'a-t-il pas de mot de passe) ? */
export async function isUnlocked(link: ShareLink): Promise<boolean> {
  if (!link.password_hash) return true
  const value = (await cookies()).get(SHARE_COOKIE)?.value
  if (!value) return false
  const expected = Buffer.from(unlockValue(link.id, link.password_hash))
  const got = Buffer.from(value)
  return got.length === expected.length && timingSafeEqual(got, expected)
}

export async function resolveShare(token: string): Promise<ShareResolution> {
  const link = await findActiveLink(token)
  if (!link) return { state: "invalid" }
  const admin = createAdminClient()
  const { data: org } = await admin.from("organizations").select("name, status, brand_color, brand_palette, logo_url").eq("id", link.organization_id).maybeSingle()
  if (!org || org.status === "suspendu") return { state: "invalid" }
  if (!(await isUnlocked(link))) return { state: "locked", link, organizationName: org.name }
  return { state: "ok", link, organizationName: org.name, brandPalette: org.brand_palette, brandColor: org.brand_color ?? null, logoUrl: org.logo_url ?? null }
}
