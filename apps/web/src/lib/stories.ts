import "server-only"

import { z } from "zod"

import type { WidgetOutcome } from "@/components/dashboards/types"
import { type Chapter, MAX_CHAPTERS, type Story } from "@/components/stories/types"
import { computeWidgets, toWidgetRecord } from "@/lib/dashboards"
import { UUID_RE, loadSources } from "@/lib/indicators"

export const chapterSchema = z.object({
  id: z.string().regex(UUID_RE),
  title: z.string().trim().min(1, "Donnez un titre à chaque chapitre.").max(200),
  text: z.string().max(4000, "4 000 caractères au maximum par chapitre."),
  highlight: z.string().max(300).nullable(),
  widget: z
    .object({
      type: z.string().max(30),
      config: z.object({
        title: z.string().max(200),
        plan: z.record(z.string(), z.unknown()),
        dataset_id: z.string().regex(UUID_RE),
        indicator_id: z.string().nullish(),
        format: z.enum(["nombre", "pourcentage", "monnaie"]).nullish(),
        unit: z.string().max(40).nullish(),
        target: z.number().nullish(),
      }),
    })
    .nullable(),
})
export const storySchema = z.object({
  id: z.string().regex(UUID_RE),
  title: z.string().trim().min(1, "Donnez un titre au récit.").max(200),
  intro: z.string().max(2000).nullable(),
  chapters: z.array(chapterSchema).max(MAX_CHAPTERS, "12 chapitres au maximum."),
})

export function toStory(row: { id: string; title: string; intro: string | null; chapters: unknown }): Story {
  const chapters: Chapter[] = []
  for (const raw of Array.isArray(row.chapters) ? row.chapters : []) {
    const c = chapterSchema.safeParse(raw)
    if (!c.success) continue
    const w = c.data.widget && toWidgetRecord({ id: c.data.id, type: c.data.widget.type, config: c.data.widget.config, position: null })
    chapters.push({ ...c.data, widget: w ? { type: w.type, config: w.config } : null })
  }
  return { id: row.id, title: row.title, intro: row.intro, chapters }
}

/** Calcule le graphique de chaque chapitre sur la version courante des données du projet du récit. */
export async function computeStory(organizationId: string, story: Story, allowed: Set<string>, projectId: string): Promise<Record<string, WidgetOutcome>> {
  const widgets = story.chapters.flatMap((c) => (c.widget ? [{ id: c.id, ...c.widget, position: { x: 0, y: 0, w: 12, h: 2 } }] : []))
  const ids = widgets.map((w) => w.config.dataset_id).filter((id) => allowed.has(id))
  return computeWidgets(widgets, await loadSources(organizationId, ids, projectId), {}, { period: null, values: {} })
}
