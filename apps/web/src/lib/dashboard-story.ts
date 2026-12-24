import { z } from "zod"

/**
 * Présentation d'un tableau de bord pour la direction : contexte, données, problèmes,
 * solutions, messages clés. Enregistrée dans `dashboards.layout.story`.
 */

const text = (max: number) => z.string().trim().max(max).default("")
const point = z.object({ title: z.string().trim().min(1).max(200), text: text(1200) })
const points = z.array(point).max(10).default([])

export const storySchema = z.object({
  visible: z.boolean().default(true),
  edited: z.boolean().default(false),
  version_id: z.string().max(60).nullable().default(null),
  context: text(3000),
  data: text(3000),
  facts: z.array(z.object({ label: z.string().max(120), value: z.string().max(60) })).max(8).default([]),
  problems_intro: text(1500),
  problems: points,
  solutions_intro: text(1500),
  solutions: points,
  messages: points,
  limits: text(2000),
  score_before: z.number().nullable().default(null),
  score_after: z.number().nullable().default(null),
})

export type DashboardStory = z.infer<typeof storySchema>
export type StoryPoint = z.infer<typeof point>

/** Lecture de `dashboards.layout` (ancien format : liste vide). */
export function parseStory(layout: unknown): DashboardStory | null {
  if (!layout || typeof layout !== "object" || Array.isArray(layout)) return null
  const parsed = storySchema.safeParse((layout as { story?: unknown }).story)
  return parsed.success ? parsed.data : null
}
