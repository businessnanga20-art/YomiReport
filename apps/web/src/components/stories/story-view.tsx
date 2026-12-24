"use client"

import { useEffect, useRef, useState } from "react"

import { AnalysisChart } from "@/components/analysis/analysis-chart"
import type { WidgetOutcome } from "@/components/dashboards/types"
import { cn } from "@/lib/utils"
import { type Chapter, type Story, fillText } from "./types"

/** Lecture d'un récit : le texte défile, le graphique du chapitre en cours reste affiché à côté. */
export function StoryView({ story, results }: { story: Story; results: Record<string, WidgetOutcome> }) {
  const [active, setActive] = useState(0)
  const refs = useRef<(HTMLElement | null)[]>([])

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.index))
      },
      { rootMargin: "-45% 0px -45% 0px" }
    )
    for (const el of refs.current) if (el) observer.observe(el)
    return () => observer.disconnect()
  }, [story.chapters.length])

  const current = story.chapters[Math.min(active, story.chapters.length - 1)]
  return (
    <article>
      {story.intro && <p className="max-w-3xl text-lg text-muted-foreground">{story.intro}</p>}
      <div className="mt-6 grid gap-x-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="space-y-12 lg:space-y-0 lg:pb-[25vh]">
          {story.chapters.map((c, i) => (
            <section
              key={c.id}
              ref={(el) => {
                refs.current[i] = el
              }}
              data-index={i}
              aria-label={c.title}
              className={cn("transition-opacity duration-300 lg:flex lg:min-h-[60vh] lg:flex-col lg:justify-center", i !== active && "lg:opacity-40")}
            >
              <p className="text-sm font-medium text-primary tabular-nums">
                {i + 1} / {story.chapters.length}
              </p>
              <h2 className="mt-1 text-xl font-semibold tracking-tight">{c.title}</h2>
              <ChapterText chapter={c} outcome={results[c.id]} />
              {c.widget && (
                <div className="mt-5 lg:hidden">
                  <ChapterChart chapter={c} outcome={results[c.id]} height={260} />
                </div>
              )}
            </section>
          ))}
        </div>
        <div className="hidden lg:block">
          <div className="sticky top-24">{current && <ChapterChart key={current.id} chapter={current} outcome={results[current.id]} height={420} />}</div>
        </div>
      </div>
    </article>
  )
}

export function ChapterText({ chapter, outcome }: { chapter: Chapter; outcome?: WidgetOutcome }) {
  const text = fillText(chapter.text, outcome?.ok ? outcome.result : null)
  return (
    <div className="mt-3 space-y-3 leading-relaxed">
      {text.split(/\n{2,}/).map((p, i) => (
        <p key={i} className="whitespace-pre-line">
          {p}
        </p>
      ))}
    </div>
  )
}

export function ChapterChart({ chapter, outcome, height }: { chapter: Chapter; outcome?: WidgetOutcome; height: number }) {
  if (!chapter.widget) return null
  const { type, config } = chapter.widget
  return (
    <figure className="rounded-xl border bg-card p-5 shadow-soft">
      <figcaption className="mb-3 font-medium">{config.title}</figcaption>
      {!outcome ? (
        <div className="animate-pulse rounded-lg bg-muted" style={{ height }} />
      ) : outcome.ok ? (
        <AnalysisChart result={outcome.result} chart={type} height={height} format={config.format} unit={config.unit} highlight={chapter.highlight} ariaLabel={config.title} />
      ) : (
        <p className="grid place-items-center text-center text-sm text-muted-foreground" style={{ height }}>
          {outcome.error}
        </p>
      )}
    </figure>
  )
}
