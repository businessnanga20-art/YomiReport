import Link from "next/link"
import { ScaleIcon } from "lucide-react"

import { cn } from "@/lib/utils"

export type LegalSection = {
  id: string
  title: string
  content: React.ReactNode
}

/** Bandeau obligatoire sur chaque modèle de page légale. */
export function LegalReviewBanner({ className }: { className?: string }) {
  return (
    <div
      role="note"
      className={cn(
        "flex gap-3 rounded-xl border border-severity-major/40 bg-severity-major/10 p-4 text-sm leading-relaxed",
        className
      )}
    >
      <ScaleIcon className="mt-0.5 size-5 shrink-0 text-severity-major" aria-hidden />
      <div>
        <p className="font-semibold">Modèle à faire relire par un juriste avant la mise en ligne</p>
        <p className="mt-1 text-muted-foreground">
          Ce document est un modèle de travail. Les éléments entre crochets (par exemple
          [Raison sociale]) doivent être complétés, et l&apos;ensemble doit être validé par un
          professionnel du droit au regard de votre situation et des lois applicables.
        </p>
      </div>
    </div>
  )
}

/** Mise en page d'un document légal : titre, bandeau de relecture, sommaire et sections numérotées. */
export function LegalDocument({
  title,
  intro,
  updatedAt = "[Date de dernière mise à jour]",
  sections,
}: {
  title: string
  intro: React.ReactNode
  updatedAt?: string
  sections: LegalSection[]
}) {
  return (
    <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8 sm:py-20">
      <header className="max-w-3xl">
        <p className="mb-3 font-mono text-xs font-medium tracking-wider text-primary uppercase">
          Informations légales
        </p>
        <h1 className="text-4xl leading-[1.1] font-semibold tracking-[-0.03em] text-balance sm:text-5xl">
          {title}
        </h1>
        <p className="mt-4 text-sm text-muted-foreground">Dernière mise à jour : {updatedAt}</p>
        <LegalReviewBanner className="mt-8" />
        <div className="mt-8 text-lg leading-relaxed text-pretty text-muted-foreground">{intro}</div>
      </header>

      <div className="mt-14 grid gap-12 lg:grid-cols-[220px_1fr] lg:gap-16">
        <nav aria-label="Sommaire" className="lg:sticky lg:top-24 lg:self-start">
          <p className="text-sm font-semibold">Sommaire</p>
          <ol className="mt-4 space-y-2 border-l text-sm">
            {sections.map((s, i) => (
              <li key={s.id}>
                <Link
                  href={`#${s.id}`}
                  className="-ml-px block border-l border-transparent py-0.5 pl-4 text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
                >
                  {i + 1}. {s.title}
                </Link>
              </li>
            ))}
          </ol>
        </nav>

        <div className="max-w-3xl">
          {sections.map((s, i) => (
            <section key={s.id} id={s.id} className="scroll-mt-24 border-t py-8 first:border-t-0 first:pt-0">
              <h2 className="text-xl font-semibold tracking-tight">
                <span className="tabular mr-2 text-muted-foreground">{i + 1}.</span>
                {s.title}
              </h2>
              <div className="legal-prose mt-4 space-y-4 text-[15px] leading-relaxed text-muted-foreground [&_li]:pl-1 [&_strong]:font-semibold [&_strong]:text-foreground [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
                {s.content}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
