import { CalendarClockIcon, ListChecksIcon, SlidersHorizontalIcon, UsersIcon } from "lucide-react"

import { AGENT_TEMPLATES } from "@/lib/agent-templates"

const POINTS = [
  { icon: ListChecksIcon, title: "Vos méthodes, écrites une fois", text: "Consignes, règles de calcul, vocabulaire et vérifications à faire avant de répondre." },
  { icon: SlidersHorizontalIcon, title: "Des réponses à votre format", text: "Concises ou détaillées, avec les graphiques, les chiffres ou les conseils en premier." },
  { icon: UsersIcon, title: "Des agents qui se complètent", text: "Un agent principal dirige l'analyse, jusqu'à quatre autres apportent leur spécialité." },
  { icon: CalendarClockIcon, title: "Au travail chaque semaine", text: "Confiez-leur une tâche programmée : l'analyse arrive au jour choisi." },
]

export function AgentsShowcase() {
  return (
    <div className="grid gap-10 lg:grid-cols-2">
      <ul className="grid content-start gap-6 sm:grid-cols-2">
        {POINTS.map(({ icon: Icon, title, text }) => (
          <li key={title}>
            <Icon className="size-5 text-primary" aria-hidden />
            <h3 className="mt-3 font-semibold tracking-tight">{title}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{text}</p>
          </li>
        ))}
      </ul>
      <div className="rounded-2xl border bg-card p-6 shadow-soft">
        <h3 className="text-sm font-semibold text-muted-foreground">{AGENT_TEMPLATES.length} modèles prêts à l&apos;emploi</h3>
        <ul className="mt-4 divide-y">
          {AGENT_TEMPLATES.map((t) => (
            <li key={t.id} className="py-3">
              <p className="text-sm font-medium">{t.name}</p>
              <p className="text-sm text-muted-foreground">{t.description}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
