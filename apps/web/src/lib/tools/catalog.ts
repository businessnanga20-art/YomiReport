import { CodeIcon, FileInputIcon, FunctionSquareIcon, LayoutTemplateIcon, type LucideIcon, PieChartIcon } from "lucide-react"

export const TOOLS: { href: string; title: string; description: string; icon: LucideIcon }[] = [
  { href: "/outils/pdf-excel", title: "PDF vers Excel", description: "Récupérez les tableaux d'un relevé, d'une facture ou d'un rapport PDF dans un classeur Excel.", icon: FileInputIcon },
  { href: "/outils/formules", title: "Formules Excel et Google Sheets", description: "Trouvez la bonne formule, adaptez-la à vos cellules, ou faites expliquer une formule existante.", icon: FunctionSquareIcon },
  { href: "/outils/graphique", title: "Créateur de graphiques", description: "Collez un tableau et obtenez un graphique à télécharger en image.", icon: PieChartIcon },
  { href: "/outils/modeles", title: "Modèles Excel", description: "Ventes, stock, budget, factures, suivi-évaluation, présence : des classeurs prêts à remplir.", icon: LayoutTemplateIcon },
  { href: "/outils/code", title: "SQL, regex et macros", description: "Requêtes SQL, expressions régulières, macros Excel et scripts Google Sheets.", icon: CodeIcon },
]

export const EXCEL_TEMPLATES = [
  { key: "ventes", title: "Suivi des ventes", description: "Montants calculés, ventes payées et en attente." },
  { key: "stock", title: "Gestion de stock", description: "Stock actuel, ruptures et articles à commander." },
  { key: "budget", title: "Budget et dépenses", description: "Reste disponible et postes dépassés." },
  { key: "factures", title: "Suivi des factures", description: "TVA, reste à payer et factures en retard." },
  { key: "indicateurs", title: "Suivi-évaluation de projet", description: "Cibles, taux de réalisation et appréciation." },
  { key: "presence", title: "Présence du personnel", description: "Présences, absences et heures travaillées." },
] as const
