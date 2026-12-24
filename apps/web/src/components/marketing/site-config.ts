import type { Metadata } from "next"

import { siteUrl } from "@/lib/supabase/env"

/** Numéro WhatsApp « Demander une démo » (format international, sans « + »). */
const DEFAULT_WHATSAPP_NUMBER = "224610324403"

/** Adresse publique du site (pour les métadonnées, le plan du site et robots.txt). */
export function publicSiteUrl(): string {
  return siteUrl()
}

/** Lien WhatsApp « Demander une démo », avec un message prérempli. */
export function demoWhatsappUrl(message = "Bonjour, je souhaite une démonstration de YomiReport."): string {
  const number = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || DEFAULT_WHATSAPP_NUMBER
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`
}

/** Liens du fondateur (pied de page et page Tarifs). */
export const FOUNDER_LINKS = {
  booking: "https://rendez-vous-coach-nac.vercel.app/",
  portfolio: "https://portfolio-nanga.vercel.app",
  linkedin: "https://www.linkedin.com/in/nanga-alexis-camara-292045242",
} as const

/** Navigation principale des pages publiques. */
export const publicNav = [
  { href: "/#fonctionnalites", label: "Fonctionnalités" },
  { href: "/connecteurs", label: "Connecteurs" },
  { href: "/#agents", label: "Agents" },
  { href: "/#domaines", label: "Domaines" },
  { href: "/tarifs", label: "Tarifs" },
  { href: "/securite", label: "Sécurité" },
] as const

/** Pages publiques indexables (plan du site). */
export const publicRoutes = [
  { path: "/", priority: 1, changeFrequency: "weekly" },
  { path: "/tarifs", priority: 0.9, changeFrequency: "monthly" },
  { path: "/connecteurs", priority: 0.8, changeFrequency: "monthly" },
  { path: "/securite", priority: 0.8, changeFrequency: "monthly" },
  { path: "/inscription", priority: 0.7, changeFrequency: "yearly" },
  { path: "/connexion", priority: 0.5, changeFrequency: "yearly" },
  { path: "/conditions", priority: 0.3, changeFrequency: "yearly" },
  { path: "/confidentialite", priority: 0.3, changeFrequency: "yearly" },
  { path: "/accord-traitement-donnees", priority: 0.3, changeFrequency: "yearly" },
] as const

/** Image de partage (fichier statique : servi sans passer par le contrôle de session). */
export const OG_IMAGE = {
  url: "/og-image.png",
  width: 1200,
  height: 630,
  alt: "YomiReport — Des données brutes au rapport, en quelques minutes",
}

/** Métadonnées SEO d'une page publique (titre, description, URL canonique, Open Graph). */
export function publicPageMetadata({
  title,
  description,
  path,
}: {
  title: string
  description: string
  path: string
}): Metadata {
  const fullTitle = `${title} · YomiReport`
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title: fullTitle,
      description,
      url: path,
      siteName: "YomiReport",
      locale: "fr_FR",
      type: "website",
      images: [OG_IMAGE],
    },
    twitter: { card: "summary_large_image", title: fullTitle, description, images: [OG_IMAGE.url] },
  }
}
