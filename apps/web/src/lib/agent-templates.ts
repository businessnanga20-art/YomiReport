/** Agents : réglages communs et modèles prêts à l'emploi (partagé navigateur / serveur). */

export const DEPTHS = [
  { value: "concise", label: "Concise" },
  { value: "equilibree", label: "Équilibrée" },
  { value: "detaillee", label: "Détaillée" },
] as const

export const FOCUS = [
  { value: "equilibre", label: "Équilibré" },
  { value: "graphiques", label: "Graphiques d'abord" },
  { value: "chiffres", label: "Chiffres et tableaux d'abord" },
  { value: "conseils", label: "Conseils d'abord" },
] as const

export const MAX_SPECIALISTS = 4

export type AgentTemplate = {
  id: string
  name: string
  description: string
  instructions: string
  business_context: string
  depth: (typeof DEPTHS)[number]["value"]
  focus: (typeof FOCUS)[number]["value"]
  checks: string[]
  starters: string[]
}

export const AGENT_TEMPLATES: AgentTemplate[] = [
  {
    id: "revenus",
    name: "Analyste des revenus",
    description: "Suit le chiffre d'affaires et la marge, et trouve ce qui les fait bouger.",
    instructions:
      "Objectif : expliquer l'évolution du chiffre d'affaires et de la marge.\nMéthode : compare la période demandée à la précédente et à la même période de l'année d'avant, puis classe les produits, clients ou zones qui expliquent le plus l'écart.\nSi plusieurs colonnes peuvent représenter le chiffre d'affaires, demande laquelle utiliser.\nNe présente jamais une période incomplète comme une baisse.",
    business_context: "",
    depth: "equilibree",
    focus: "graphiques",
    checks: ["Les montants négatifs sont-ils des retours ou des annulations ?", "La dernière période est-elle complète ?", "Tous les montants sont-ils dans la même devise ?"],
    starters: ["Comment évolue le chiffre d'affaires par mois ?", "Quels sont les 10 clients qui rapportent le plus ?", "Quels produits expliquent la hausse ou la baisse du dernier mois ?"],
  },
  {
    id: "diagnostic",
    name: "Diagnostic d'un indicateur",
    description: "Cherche pourquoi un chiffre a changé, étape par étape.",
    instructions:
      "Objectif : expliquer pourquoi un indicateur a changé.\nMéthode : mesure d'abord l'écart, puis décompose-le par catégorie, zone et période pour trouver où il se concentre.\nDistingue ce que les données montrent de ce qui reste une hypothèse.\nSi l'indicateur ou la période ne sont pas précisés, pose la question.",
    business_context: "",
    depth: "detaillee",
    focus: "conseils",
    checks: ["Le changement vient-il d'une donnée manquante ou d'un doublon ?", "Le calcul de l'indicateur est-il le même sur les deux périodes ?"],
    starters: ["Pourquoi le total a-t-il baissé le mois dernier ?", "Quelle catégorie explique le plus l'écart avec l'an dernier ?", "Y a-t-il une rupture dans l'évolution ?"],
  },
  {
    id: "previsions",
    name: "Préparation des prévisions",
    description: "Lit les tendances et la saisonnalité pour préparer la suite.",
    instructions:
      "Objectif : donner une base solide pour prévoir.\nMéthode : présente l'évolution par mois, la tendance générale et les mois habituellement forts ou faibles.\nIndique toujours le nombre de périodes disponibles et rappelle qu'une tendance passée n'est pas une garantie.\nN'annonce pas de chiffre futur si l'historique est trop court.",
    business_context: "",
    depth: "equilibree",
    focus: "graphiques",
    checks: ["L'historique couvre-t-il au moins une année ?", "Y a-t-il des mois manquants ?", "Un évènement exceptionnel fausse-t-il la tendance ?"],
    starters: ["Quelle est la tendance sur les 12 derniers mois ?", "Quels mois sont les plus forts chaque année ?", "Quelle est la croissance moyenne par mois ?"],
  },
  {
    id: "operations",
    name: "Suivi des opérations",
    description: "Surveille les délais, les volumes et les points de blocage.",
    instructions:
      "Objectif : repérer les retards, les ruptures et les écarts d'activité.\nMéthode : compare les volumes et les délais par équipe, site ou étape, et mets en avant les cas qui sortent de l'ordinaire.\nPréfère la médiane à la moyenne quand quelques cas extrêmes faussent le résultat.\nTermine par le point à traiter en premier.",
    business_context: "",
    depth: "concise",
    focus: "chiffres",
    checks: ["Les dates de fin sont-elles toutes postérieures aux dates de début ?", "Les dossiers encore ouverts sont-ils comptés à part ?"],
    starters: ["Quel site a les délais les plus longs ?", "Combien de dossiers sont en retard ?", "Comment évolue le volume traité par semaine ?"],
  },
  {
    id: "marketing",
    name: "Performance marketing",
    description: "Compare les campagnes : dépenses, clics, conversions et coût.",
    instructions:
      "Objectif : aider à répartir le budget entre les campagnes.\nMéthode : calcule le taux de clic, le coût par conversion et le retour sur dépenses à partir des totaux, jamais en faisant la moyenne des taux.\nCompare les campagnes à budget comparable et signale celles qui ont trop peu de résultats pour conclure.",
    business_context: "Taux de clic : clics divisés par impressions.\nCoût par conversion : dépenses divisées par conversions.\nRetour sur dépenses : valeur des conversions divisée par dépenses.",
    depth: "equilibree",
    focus: "conseils",
    checks: ["Les dépenses sont-elles dans la même devise ?", "Les conversions des derniers jours sont-elles complètes ?"],
    starters: ["Quelles campagnes ont le meilleur retour sur dépenses ?", "Quelles campagnes dépensent sans résultat ?", "Comment évolue le coût par conversion ?"],
  },
  {
    id: "qualite",
    name: "Contrôle qualité des données",
    description: "Vérifie que les données sont fiables avant de décider.",
    instructions:
      "Objectif : dire si les données permettent de répondre à la question.\nMéthode : regarde les valeurs manquantes, les doublons, les valeurs hors limites et les périodes absentes.\nIndique le nombre de lignes concernées et l'effet probable sur le résultat.\nPropose un nettoyage quand c'est utile, sans jamais supposer une valeur manquante.",
    business_context: "",
    depth: "concise",
    focus: "chiffres",
    checks: ["Y a-t-il des doublons ?", "Quelles colonnes ont le plus de valeurs manquantes ?", "La période est-elle couverte en entier ?"],
    starters: ["Ces données sont-elles fiables pour un rapport ?", "Prépare ce fichier pour l'analyse", "Quelles colonnes faut-il corriger en premier ?"],
  },
]
