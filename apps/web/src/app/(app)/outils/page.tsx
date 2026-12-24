import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRightIcon } from "lucide-react"

import { PageHeader } from "@/components/app-shell/app-shell"
import { TOOLS } from "@/lib/tools/catalog"

export const metadata: Metadata = { title: "Outils" }

export default function ToolsPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-8">
      <PageHeader title="Outils" description="Des aides rapides pour vos fichiers, sans créer de projet." />
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {TOOLS.map((t) => (
          <li key={t.href}>
            <Link
              href={t.href}
              className="group flex h-full flex-col rounded-xl border bg-card p-5 shadow-soft transition-colors hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <span className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <t.icon className="size-5" aria-hidden />
              </span>
              <span className="mt-4 flex items-center gap-1.5 font-semibold tracking-tight">
                {t.title}
                <ArrowRightIcon className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
              </span>
              <span className="mt-1 text-sm text-muted-foreground">{t.description}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
