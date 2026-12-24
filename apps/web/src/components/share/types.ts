export type ShareTarget = { type: "dashboard" | "story"; id: string }

export type ShareLinkView = {
  id: string
  token: string
  expires_at: string | null
  has_password: boolean
  revoked: boolean
  expired: boolean
  created_at: string
  /** Lien d'intégration (iframe) : seuls les sites listés peuvent l'afficher. */
  embed: boolean
  embed_sites: string[]
  embed_theme: "clair" | "sombre"
}
