/** Variables publiques Supabase (lisibles côté navigateur, protégées par la RLS). */
export function supabaseUrl(): string {
  const value = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!value) throw new Error("NEXT_PUBLIC_SUPABASE_URL n'est pas configurée.")
  return value
}

export function supabaseAnonKey(): string {
  const value = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!value) throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY n'est pas configurée.")
  return value
}

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "")
}
