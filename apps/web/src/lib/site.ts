export const site = {
  name: "YomiReport",
  promise:
    "Déposez vos données. Recevez un fichier propre, vos indicateurs et votre rapport, en quelques minutes.",
}

/** Lien « Demander une démo » (WhatsApp). Numéro au format international sans « + ». */
export function whatsappDemoUrl(): string {
  const number = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER ?? ""
  const text = encodeURIComponent("Bonjour, je souhaite une démonstration de YomiReport.")
  return number ? `https://wa.me/${number}?text=${text}` : `https://wa.me/?text=${text}`
}

export const marketingNav = [
  { href: "/#fonctionnalites", label: "Fonctionnalités" },
  { href: "/#domaines", label: "Domaines" },
  { href: "/#securite", label: "Sécurité" },
  { href: "/#tarifs", label: "Tarifs" },
  { href: "/#faq", label: "FAQ" },
] as const
