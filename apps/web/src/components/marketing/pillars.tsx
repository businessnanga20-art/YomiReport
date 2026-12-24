import {
  ArrowDownRightIcon,
  ArrowUpRightIcon,
  CheckIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  LayoutDashboardIcon,
  ListChecksIcon,
  MessageSquareTextIcon,
  ScanSearchIcon,
} from "lucide-react"

import { cn } from "@/lib/utils"

const FAMILIES = [
  { code: "STR", label: "Structure", n: 10 },
  { code: "TYP", label: "Types", n: 9 },
  { code: "MAN", label: "Manquants", n: 6 },
  { code: "DOU", label: "Doublons", n: 4 },
  { code: "INC", label: "Écriture", n: 6 },
  { code: "ABE", label: "Aberrants", n: 5 },
  { code: "FMT", label: "Formats", n: 5 },
  { code: "LOG", label: "Logique", n: 6 },
  { code: "REL", label: "Liens", n: 3 },
  { code: "UNI", label: "Unités", n: 3 },
  { code: "PER", label: "Personnel", n: 3 },
]

function PillarCard({
  icon: Icon,
  index,
  title,
  description,
  className,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>
  index: string
  title: string
  description: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <article
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-2xl border bg-card p-6 shadow-soft transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift",
        className
      )}
    >
      <div className="flex items-center justify-between">
        <div className="flex size-10 items-center justify-center rounded-xl border bg-surface-2/60">
          <Icon className="size-[18px] text-primary" />
        </div>
        <span className="font-mono text-xs text-muted-foreground">{index}</span>
      </div>
      <h3 className="mt-5 text-lg font-semibold tracking-tight">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>
      <div className="mt-6 flex-1">{children}</div>
    </article>
  )
}

export function Pillars() {
  return (
    <div className="grid gap-4 md:grid-cols-6">
      {/* 1. Audit */}
      <PillarCard
        icon={ScanSearchIcon}
        index="01"
        title="Audit exhaustif, de A à Z"
        description="60 contrôles répartis en 11 familles détectent chaque anomalie, l'expliquent simplement et chiffrent son impact sur vos analyses."
        className="md:col-span-4"
      >
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {FAMILIES.map((f) => (
            <div
              key={f.code}
              className="rounded-lg border bg-surface-2/40 px-2.5 py-2 transition-colors group-hover:bg-surface-2/70"
            >
              <p className="font-mono text-[11px] font-medium text-primary">{f.code}</p>
              <p className="truncate text-xs text-muted-foreground">{f.label}</p>
              <p className="tabular mt-0.5 text-sm font-semibold">{f.n}</p>
            </div>
          ))}
          <div className="flex items-center justify-center rounded-lg border border-dashed px-2.5 py-2 text-center text-xs text-muted-foreground">
            + vos règles
          </div>
        </div>
      </PillarCard>

      {/* 2. Corrections */}
      <PillarCard
        icon={ListChecksIcon}
        index="02"
        title="Corrections guidées"
        description="Un plan ordonné, étape par étape. Vous validez tout ; chaque étape est annulable."
        className="md:col-span-2"
      >
        <ol className="space-y-2">
          {["Structure", "Types", "Manquants", "Écriture", "Doublons"].map((s, i) => (
            <li key={s} className="flex items-center gap-2.5 text-sm">
              <span
                className={cn(
                  "flex size-5 items-center justify-center rounded-full text-[10px] font-semibold",
                  i < 3 ? "bg-success text-white" : "border text-muted-foreground"
                )}
              >
                {i < 3 ? <CheckIcon className="size-3" strokeWidth={3} /> : i + 1}
              </span>
              <span className={cn(i >= 3 && "text-muted-foreground")}>{s}</span>
            </li>
          ))}
        </ol>
      </PillarCard>

      {/* 3. Indicateurs */}
      <PillarCard
        icon={LayoutDashboardIcon}
        index="03"
        title="Indicateurs et tableaux de bord"
        description="Proposés automatiquement selon votre domaine, avec comparaisons entre périodes."
        className="md:col-span-2"
      >
        <div className="rounded-xl border bg-surface-2/30 p-3.5">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-[11px] text-muted-foreground">Chiffre d&apos;affaires T3</p>
              <p className="tabular text-xl font-semibold tracking-tight">4,82 Md GNF</p>
            </div>
            <span className="inline-flex items-center gap-0.5 rounded-md bg-success/10 px-1.5 py-0.5 text-xs font-medium text-success">
              <ArrowUpRightIcon className="size-3" />
              12,4 %
            </span>
          </div>
          <div className="mt-3 flex h-16 items-end gap-1.5" aria-hidden>
            {[38, 52, 46, 61, 58, 72, 66, 84, 79, 92].map((h, i) => (
              <div
                key={i}
                className={cn("flex-1 rounded-t-[3px]", i >= 7 ? "bg-primary" : "bg-primary/25")}
                style={{ height: `${h}%` }}
              />
            ))}
          </div>
        </div>
      </PillarCard>

      {/* 4. Rapports */}
      <PillarCard
        icon={FileTextIcon}
        index="04"
        title="Rapports PDF, Excel et PowerPoint"
        description="Page de garde à vos couleurs, résumé exécutif, graphiques et commentaires rédigés, prêts pour un directeur ou un bailleur."
        className="md:col-span-2"
      >
        <div className="relative h-[118px]">
          <div className="absolute top-2 left-6 h-[110px] w-[86px] rotate-[-6deg] rounded-lg border bg-card p-2 shadow-soft">
            <FileSpreadsheetIcon className="size-4 text-success" />
            <div className="mt-2 space-y-1">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="grid grid-cols-3 gap-0.5">
                  <div className="h-1.5 rounded-sm bg-surface-2" />
                  <div className="h-1.5 rounded-sm bg-surface-2" />
                  <div className="h-1.5 rounded-sm bg-success/30" />
                </div>
              ))}
            </div>
          </div>
          <div className="absolute top-0 left-[92px] h-[114px] w-[90px] rotate-[4deg] rounded-lg border bg-card p-2 shadow-lift">
            <div className="h-6 rounded bg-gradient-to-r from-primary to-brand-accent" />
            <div className="mt-1.5 h-1.5 w-3/4 rounded-sm bg-foreground/20" />
            <div className="mt-1 h-1.5 w-1/2 rounded-sm bg-surface-2" />
            <div className="mt-2 flex h-8 items-end gap-0.5">
              {[40, 65, 50, 80, 70].map((h, i) => (
                <div key={i} className="flex-1 rounded-t-sm bg-primary/60" style={{ height: `${h}%` }} />
              ))}
            </div>
            <div className="mt-1.5 h-1 w-full rounded-sm bg-surface-2" />
          </div>
        </div>
      </PillarCard>

      {/* 5. Assistant */}
      <PillarCard
        icon={MessageSquareTextIcon}
        index="05"
        title="Assistant « mission »"
        description="Posez une question en français : chiffre expliqué, tableau, graphique et code, immédiatement."
        className="md:col-span-2"
      >
        <div className="space-y-2.5">
          <div className="ml-auto w-fit max-w-[90%] rounded-2xl rounded-br-md bg-primary px-3 py-2 text-[12.5px] text-primary-foreground">
            Quels produits ont baissé de plus de 10 % ?
          </div>
          <div className="w-[92%] rounded-2xl rounded-bl-md border bg-surface-2/40 px-3 py-2.5 text-[12.5px]">
            <p>
              <span className="font-semibold">3 produits</span> sont en baisse au T3 par rapport au T2.
            </p>
            <div className="mt-2 space-y-1">
              {[
                ["Riz local 25 kg", "−18,2 %"],
                ["Huile 5 L", "−12,7 %"],
              ].map(([p, v]) => (
                <div key={p} className="flex justify-between text-[11.5px]">
                  <span className="text-muted-foreground">{p}</span>
                  <span className="tabular inline-flex items-center gap-0.5 font-medium text-severity-blocking">
                    <ArrowDownRightIcon className="size-3" />
                    {v}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </PillarCard>
    </div>
  )
}
