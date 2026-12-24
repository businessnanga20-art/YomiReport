import { createServerClient } from "@supabase/ssr"
import { type NextRequest, NextResponse } from "next/server"

/** Pages publiques : accessibles sans connexion. */
const PUBLIC_PREFIXES = [
  "/connexion",
  "/inscription",
  "/mot-de-passe-oublie",
  "/invitation",
  "/auth",
  "/tarifs",
  "/connecteurs",
  "/securite",
  "/conditions",
  "/confidentialite",
  "/accord-traitement-donnees",
  "/partage",
  "/integration",
  "/maps",
  "/maintenance",
  // Appels serveur à serveur : protégés par secret (tâches planifiées) ou signature (webhooks).
  "/api/cron",
  "/api/paiements/webhook",
]

/** Accessibles même en maintenance (connexion du super-admin, pages publiques). */
const MAINTENANCE_ALLOWED = ["/connexion", "/auth", "/maintenance", "/api/cron", "/api/paiements/webhook", "/tarifs",
  "/connecteurs", "/securite", "/conditions", "/confidentialite", "/accord-traitement-donnees"]

/** Le mode maintenance est relu au plus toutes les 30 secondes par instance. */
let maintenanceCache: { value: boolean; at: number } | null = null

async function isMaintenanceOn(): Promise<boolean> {
  if (maintenanceCache && Date.now() - maintenanceCache.at < 30_000) return maintenanceCache.value
  let value = false
  try {
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/platform_settings?select=maintenance_mode&id=eq.true`,
      {
        headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! },
        signal: AbortSignal.timeout(2000),
      }
    )
    if (res.ok) {
      const rows = (await res.json()) as { maintenance_mode?: boolean }[]
      value = Boolean(rows[0]?.maintenance_mode)
    }
  } catch {
    // En cas d'erreur réseau, on ne bloque pas la plateforme.
    value = maintenanceCache?.value ?? false
  }
  maintenanceCache = { value, at: Date.now() }
  return value
}

/** Pages réservées aux visiteurs non connectés (redirigés vers l'application sinon). */
const GUEST_ONLY = ["/connexion", "/inscription"]

function isPublic(pathname: string) {
  if (pathname === "/") return true
  return PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"))
}

/**
 * Qui peut afficher la page dans un cadre (iframe) : personne d'autre que YomiReport,
 * sauf une intégration, réservée aux sites choisis à sa création.
 */
async function frameAncestors(pathname: string): Promise<string> {
  const token = /^\/integration\/([A-Za-z0-9_-]{16,128})$/.exec(pathname)?.[1]
  if (!token) return "'self'"
  try {
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY!
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/share_links?select=embed_sites&token=eq.${token}&embed=is.true&revoked=is.false`,
      { headers: { apikey: key, authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(3000) }
    )
    const rows = res.ok ? ((await res.json()) as { embed_sites: string[] }[]) : []
    const sites = (rows[0]?.embed_sites ?? []).filter((s) => /^https?:\/\/[a-z0-9.-]+(:\d+)?$/.test(s))
    return sites.length ? sites.join(" ") : "'none'"
  } catch {
    return "'none'"
  }
}

/**
 * Rafraîchit la session Supabase (cookies) à chaque requête et fait une
 * vérification « optimiste » : un visiteur non connecté est renvoyé vers la
 * connexion. Les vraies vérifications de droits restent côté serveur (RLS).
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) request.cookies.set(name, value)
          response = NextResponse.next({ request })
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options)
          }
        },
      },
    }
  )

  const { data } = await supabase.auth.getClaims()
  const signedIn = Boolean(data?.claims?.sub)
  const { pathname, search } = request.nextUrl

  if (!signedIn && !isPublic(pathname)) {
    const url = request.nextUrl.clone()
    url.pathname = "/connexion"
    url.search = ""
    url.searchParams.set("suite", pathname + search)
    return NextResponse.redirect(url)
  }

  // Mode maintenance : tout le monde vers /maintenance, sauf le super-administrateur.
  if (!MAINTENANCE_ALLOWED.some((p) => pathname === p || pathname.startsWith(p + "/")) && (await isMaintenanceOn())) {
    let superAdmin = false
    if (signedIn) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("is_super_admin, status")
        .eq("id", data!.claims!.sub as string)
        .maybeSingle()
      superAdmin = Boolean(profile?.is_super_admin && profile.status === "actif")
    }
    if (!superAdmin && pathname !== "/") {
      const url = request.nextUrl.clone()
      url.pathname = "/maintenance"
      url.search = ""
      return NextResponse.redirect(url)
    }
  }

  // Compte supprimé ou suspendu : le jeton est encore valide mais les pages refusent l'accès.
  // On efface la session, sinon /connexion et /projets se renverraient l'un à l'autre sans fin.
  if (signedIn && pathname === "/connexion" && request.nextUrl.searchParams.get("erreur") === "session") {
    for (const { name } of request.cookies.getAll()) if (/^sb-.+-auth-token/.test(name)) response.cookies.set(name, "", { path: "/", maxAge: 0 })
    response.headers.set("Content-Security-Policy", "frame-ancestors 'self'")
    return response
  }

  if (signedIn && GUEST_ONLY.some((p) => pathname === p)) {
    const url = request.nextUrl.clone()
    url.pathname = "/projets"
    url.search = ""
    return NextResponse.redirect(url)
  }

  response.headers.set("Content-Security-Policy", `frame-ancestors ${await frameAncestors(pathname)}`)
  return response
}

export const config = {
  matcher: [
    // Tout sauf les fichiers statiques et les images.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)",
  ],
}
