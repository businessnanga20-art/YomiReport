import type { MetadataRoute } from "next"

import { publicSiteUrl } from "@/components/marketing/site-config"

/** Seules les pages publiques sont indexables ; l'espace connecté et les partages ne le sont pas. */
export default function robots(): MetadataRoute.Robots {
  const base = publicSiteUrl()
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/auth/",
        "/partage/",
        "/invitation/",
        "/projets",
        "/assistant",
        "/rapports",
        "/reglages",
        "/abonnement",
        "/profil",
        "/admin",
        "/organisation/",
      ],
    },
    sitemap: `${base}/sitemap.xml`,
  }
}
