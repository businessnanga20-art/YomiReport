import type { EmailOtpType } from "@supabase/supabase-js"
import { type NextRequest, NextResponse } from "next/server"

import { finalizeOnboarding } from "@/lib/onboarding"
import { createClient } from "@/lib/supabase/server"
import { safeNext } from "@/lib/validation"

/**
 * Point d'arrivée des liens envoyés par e-mail (confirmation d'inscription,
 * réinitialisation du mot de passe). Ouvre la session puis redirige.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl
  const next = safeNext(searchParams.get("suite"))
  const code = searchParams.get("code")
  const tokenHash = searchParams.get("token_hash")
  const type = searchParams.get("type") as EmailOtpType | null

  const supabase = await createClient()
  let ok = false

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    ok = !error
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
    ok = !error
  }

  if (!ok) {
    return NextResponse.redirect(new URL("/connexion?erreur=lien", origin))
  }

  try {
    await finalizeOnboarding()
  } catch {
    // L'utilisateur pourra créer son organisation depuis /organisation/nouvelle.
  }
  return NextResponse.redirect(new URL(next, origin))
}
