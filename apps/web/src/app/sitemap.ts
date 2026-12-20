import type { MetadataRoute } from "next"

import { publicRoutes, publicSiteUrl } from "@/components/marketing/site-config"

export default function sitemap(): MetadataRoute.Sitemap {
  const base = publicSiteUrl()
  return publicRoutes.map((route) => ({
    url: route.path === "/" ? base : `${base}${route.path}`,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }))
}
