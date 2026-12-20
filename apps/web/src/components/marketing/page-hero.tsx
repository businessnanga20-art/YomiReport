/** En-tête des pages publiques secondaires (Tarifs, Sécurité, pages légales). */
export function PageHero({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string
  title: React.ReactNode
  description?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <section className="relative overflow-hidden border-b">
      <div className="bg-grid mask-radial absolute inset-0 -z-10" aria-hidden />
      <div className="mx-auto max-w-3xl px-5 pt-16 pb-14 text-center sm:px-8 sm:pt-24 sm:pb-20">
        <p className="mb-3 font-mono text-xs font-medium tracking-wider text-primary uppercase">
          {eyebrow}
        </p>
        <h1 className="text-4xl leading-[1.1] font-semibold tracking-[-0.03em] text-balance sm:text-5xl">
          {title}
        </h1>
        {description && (
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-pretty text-muted-foreground">
            {description}
          </p>
        )}
        {children}
      </div>
    </section>
  )
}
