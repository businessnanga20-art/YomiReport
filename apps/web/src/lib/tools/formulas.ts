import { F, type Recipe } from "./recipes"

/** Fonctions connues : nom anglais → [nom français, rôle]. */
export const FUNCTIONS: Record<string, [string, string]> = {
  SUM: ["SOMME", "additionne les valeurs"],
  SUMIF: ["SOMME.SI", "additionne les valeurs qui respectent une condition"],
  SUMIFS: ["SOMME.SI.ENS", "additionne les valeurs qui respectent toutes les conditions"],
  SUMPRODUCT: ["SOMMEPROD", "multiplie les plages ligne par ligne puis additionne"],
  AVERAGE: ["MOYENNE", "calcule la moyenne"],
  AVERAGEIF: ["MOYENNE.SI", "calcule la moyenne des valeurs qui respectent une condition"],
  AVERAGEIFS: ["MOYENNE.SI.ENS", "calcule la moyenne des valeurs qui respectent toutes les conditions"],
  COUNT: ["NB", "compte les cellules qui contiennent un nombre"],
  COUNTA: ["NBVAL", "compte les cellules non vides"],
  COUNTBLANK: ["NB.VIDE", "compte les cellules vides"],
  COUNTIF: ["NB.SI", "compte les cellules qui respectent une condition"],
  COUNTIFS: ["NB.SI.ENS", "compte les lignes qui respectent toutes les conditions"],
  MIN: ["MIN", "donne la plus petite valeur"],
  MAX: ["MAX", "donne la plus grande valeur"],
  MEDIAN: ["MEDIANE", "donne la valeur du milieu"],
  LARGE: ["GRANDE.VALEUR", "donne la n-ième plus grande valeur"],
  SMALL: ["PETITE.VALEUR", "donne la n-ième plus petite valeur"],
  RANK: ["RANG", "donne le rang d'une valeur dans une liste"],
  "STDEV.S": ["ECARTYPE.STANDARD", "mesure la dispersion des valeurs (écart type)"],
  ROUND: ["ARRONDI", "arrondit au nombre de décimales demandé"],
  ROUNDUP: ["ARRONDI.SUP", "arrondit vers le haut"],
  ROUNDDOWN: ["ARRONDI.INF", "arrondit vers le bas"],
  ABS: ["ABS", "donne la valeur sans son signe"],
  INT: ["ENT", "garde la partie entière"],
  MOD: ["MOD", "donne le reste d'une division"],
  IF: ["SI", "choisit un résultat selon une condition"],
  IFS: ["SI.CONDITIONS", "teste plusieurs conditions dans l'ordre"],
  IFERROR: ["SIERREUR", "remplace une erreur par une autre valeur"],
  AND: ["ET", "vrai si toutes les conditions sont vraies"],
  OR: ["OU", "vrai si au moins une condition est vraie"],
  NOT: ["NON", "inverse une condition"],
  VLOOKUP: ["RECHERCHEV", "cherche une valeur dans la première colonne d'un tableau et renvoie une autre colonne"],
  HLOOKUP: ["RECHERCHEH", "cherche une valeur dans la première ligne d'un tableau"],
  XLOOKUP: ["RECHERCHEX", "cherche une valeur dans une colonne et renvoie la valeur d'une autre colonne"],
  INDEX: ["INDEX", "renvoie la valeur placée à une position donnée"],
  MATCH: ["EQUIV", "donne la position d'une valeur dans une liste"],
  UNIQUE: ["UNIQUE", "donne la liste sans les doublons"],
  FILTER: ["FILTRE", "garde seulement les lignes qui respectent une condition"],
  SORT: ["TRIER", "trie une liste"],
  LEFT: ["GAUCHE", "prend les premiers caractères"],
  RIGHT: ["DROITE", "prend les derniers caractères"],
  MID: ["STXT", "prend des caractères au milieu d'un texte"],
  LEN: ["NBCAR", "compte les caractères"],
  TRIM: ["SUPPRESPACE", "supprime les espaces inutiles"],
  UPPER: ["MAJUSCULE", "met en majuscules"],
  LOWER: ["MINUSCULE", "met en minuscules"],
  PROPER: ["NOMPROPRE", "met une majuscule à chaque mot"],
  FIND: ["TROUVE", "donne la position d'un texte dans un autre"],
  SEARCH: ["CHERCHE", "donne la position d'un texte, sans tenir compte des majuscules"],
  SUBSTITUTE: ["SUBSTITUE", "remplace un texte par un autre"],
  CONCATENATE: ["CONCATENER", "assemble plusieurs textes"],
  TEXTJOIN: ["JOINDRE.TEXTE", "assemble des textes avec un séparateur"],
  TEXT: ["TEXTE", "affiche un nombre ou une date dans un format choisi"],
  VALUE: ["CNUM", "transforme un texte en nombre"],
  TODAY: ["AUJOURDHUI", "donne la date du jour"],
  NOW: ["MAINTENANT", "donne la date et l'heure"],
  DATE: ["DATE", "construit une date à partir de l'année, du mois et du jour"],
  YEAR: ["ANNEE", "donne l'année d'une date"],
  MONTH: ["MOIS", "donne le numéro du mois"],
  DAY: ["JOUR", "donne le jour du mois"],
  WEEKDAY: ["JOURSEM", "donne le numéro du jour de la semaine"],
  EDATE: ["MOIS.DECALER", "ajoute des mois à une date"],
  EOMONTH: ["FIN.MOIS", "donne le dernier jour du mois"],
  NETWORKDAYS: ["NB.JOURS.OUVRES", "compte les jours ouvrés entre deux dates"],
  WORKDAY: ["SERIE.JOUR.OUVRE", "ajoute des jours ouvrés à une date"],
  DATEDIF: ["DATEDIF", "mesure l'écart entre deux dates"],
  ISBLANK: ["ESTVIDE", "vérifie si une cellule est vide"],
  ISNUMBER: ["ESTNUM", "vérifie si une valeur est un nombre"],
  PMT: ["VPM", "calcule la mensualité d'un prêt"],
  TRUE: ["VRAI", "vrai"],
  FALSE: ["FAUX", "faux"],
}
const TO_EN = Object.fromEntries(Object.entries(FUNCTIONS).map(([en, [fr]]) => [fr, en]))

type Token = { type: "string" | "word" | "number" | "sep" | "open" | "close" | "op"; text: string }

function tokenize(source: string): Token[] {
  const out: Token[] = []
  const re = /"(?:[^"]|"")*"|'(?:[^']|'')*'![$A-Z0-9:]*|\d+(?:[.,]\d+)?(?![\w.])|[\p{L}_$][\p{L}\p{N}_.$!]*|<>|<=|>=|\s+|./gu
  for (const [text] of source.matchAll(re)) {
    if (/^\s+$/.test(text)) continue
    const type: Token["type"] = text.startsWith('"')
      ? "string"
      : /^\d/.test(text)
        ? "number"
        : /^[\p{L}_$']/u.test(text)
          ? "word"
          : text === "(" ? "open" : text === ")" ? "close" : text === ";" || text === "," ? "sep" : "op"
    out.push({ type, text })
  }
  return out
}

/** Formule anglaise (« , ») → Excel en français (« ; »). Les textes entre guillemets ne changent pas. */
export function toFrench(formula: string): string {
  return tokenize(formula)
    .map((t) => {
      if (t.type === "word") return FUNCTIONS[t.text.toUpperCase()]?.[0] ?? t.text
      if (t.type === "number") return t.text.replace(".", ",")
      return t.type === "sep" ? ";" : t.text
    })
    .join("")
}

export type Explained = { name: string; role: string | null; args: string[]; depth: number }

/** Explication d'une formule française ou anglaise, fonction par fonction, de l'extérieur vers l'intérieur. */
export function explainFormula(source: string): { ok: true; steps: Explained[] } | { ok: false; error: string } {
  const text = source.trim().replace(/^=/, "")
  if (!text) return { ok: false, error: "Collez une formule à expliquer." }
  if (text.length > 4000) return { ok: false, error: "Cette formule est trop longue." }
  // En français, « ; » sépare les arguments et « , » les décimales.
  const french = text.replace(/"(?:[^"]|"")*"/g, "").includes(";")
  const tokens = tokenize(text)
  if (!french) {
    for (let i = tokens.length - 1; i >= 0; i--) {
      const m = tokens[i].type === "number" ? /^(\d+),(\d+)$/.exec(tokens[i].text) : null
      if (m) tokens.splice(i, 1, { type: "number", text: m[1] }, { type: "sep", text: "," }, { type: "number", text: m[2] })
    }
  }
  const steps: Explained[] = []
  const stack: { step: Explained | null; arg: string }[] = [{ step: null, arg: "" }]
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    const top = stack[stack.length - 1]
    if (t.type === "word" && tokens[i + 1]?.type === "open") {
      const upper = t.text.toUpperCase()
      const known = FUNCTIONS[upper] ?? FUNCTIONS[TO_EN[upper] ?? ""]
      const step: Explained = { name: upper, role: known?.[1] ?? null, args: [], depth: stack.filter((s) => s.step).length }
      steps.push(step)
      stack.push({ step, arg: "" })
      i++
    } else if (t.type === "open") {
      stack.push({ step: null, arg: "" })
    } else if (t.type === "close") {
      if (stack.length === 1) return { ok: false, error: "Une parenthèse est fermée sans avoir été ouverte." }
      const done = stack.pop()!
      const parent = stack[stack.length - 1]
      if (done.step) {
        if (done.arg || done.step.args.length) done.step.args.push(done.arg)
        parent.arg += `${done.step.name}(…)`
      } else parent.arg += `(${done.arg})`
    } else if (t.type === "sep" && top.step) {
      top.step.args.push(top.arg)
      top.arg = ""
    } else top.arg += t.text
  }
  if (stack.length > 1) return { ok: false, error: `Il manque ${stack.length - 1} parenthèse(s) fermante(s).` }
  if (!steps.length) return { ok: false, error: "Aucune fonction n'a été trouvée : c'est un calcul simple ou une référence." }
  return { ok: true, steps }
}

const q = (s: string) => `"${s.replace(/"/g, '""')}"`
/** Critère : un nombre reste un nombre, le reste devient un texte. */
const crit = (s: string) => (/^-?\d+(?:[.,]\d+)?$/.test(s) ? s.replace(",", ".") : q(s))
const c = (col: string) => `${col}:${col}`

export const FORMULA_RECIPES: Recipe[] = [
  { id: "sum", group: "Totaux", title: "Total d'une colonne", words: "somme additionner", fields: [F.col("a", "Colonne", "B")], build: (v) => `=SUM(${c(v.a)})` },
  { id: "sumif", group: "Totaux", title: "Total avec une condition", words: "somme si additionner egal ventes par", fields: [F.col("a", "Colonne à additionner", "C"), F.col("b", "Colonne de la condition", "A"), F.text("x", "Égale à", "Conakry")], build: (v) => `=SUMIFS(${c(v.a)},${c(v.b)},${crit(v.x)})` },
  { id: "sumifs", group: "Totaux", title: "Total avec deux conditions", words: "somme plusieurs criteres et", fields: [F.col("a", "Colonne à additionner", "D"), F.col("b", "Première colonne", "A"), F.text("x", "Égale à", "Conakry"), F.col("d", "Deuxième colonne", "B"), F.text("y", "Égale à", "Riz")], build: (v) => `=SUMIFS(${c(v.a)},${c(v.b)},${crit(v.x)},${c(v.d)},${crit(v.y)})` },
  { id: "sumdates", group: "Totaux", title: "Total entre deux dates", words: "somme periode mois debut fin", fields: [F.col("a", "Colonne à additionner", "C"), F.col("b", "Colonne des dates", "A"), F.cell("x", "Cellule de la date de début", "F1"), F.cell("y", "Cellule de la date de fin", "F2")], build: (v) => `=SUMIFS(${c(v.a)},${c(v.b)},">="&${v.x},${c(v.b)},"<="&${v.y})` },
  { id: "product", group: "Totaux", title: "Total de quantité × prix", words: "chiffre affaires multiplier sommeprod montant", fields: [F.range("a", "Quantités", "B2:B100"), F.range("b", "Prix", "C2:C100")], build: (v) => `=SUMPRODUCT(${v.a},${v.b})` },
  { id: "avg", group: "Moyennes et classements", title: "Moyenne avec une condition", words: "moyen", fields: [F.col("a", "Colonne à moyenner", "C"), F.col("b", "Colonne de la condition", "A"), F.text("x", "Égale à", "Conakry")], build: (v) => `=AVERAGEIFS(${c(v.a)},${c(v.b)},${crit(v.x)})` },
  { id: "median", group: "Moyennes et classements", title: "Médiane d'une colonne", words: "milieu", fields: [F.col("a", "Colonne", "B")], build: (v) => `=MEDIAN(${c(v.a)})` },
  { id: "topavg", group: "Moyennes et classements", title: "N-ième plus grande valeur", words: "top meilleur maximum classement", fields: [F.col("a", "Colonne", "C"), F.num("n", "Rang", "1")], build: (v) => `=LARGE(${c(v.a)},${v.n})` },
  { id: "rank", group: "Moyennes et classements", title: "Rang d'une valeur", words: "classement position", fields: [F.cell("a", "Valeur", "B2"), F.range("b", "Liste complète", "$B$2:$B$100")], build: (v) => `=RANK(${v.a},${v.b})` },
  { id: "countif", group: "Compter", title: "Compter avec une condition", words: "nombre combien egal", fields: [F.col("a", "Colonne", "A"), F.text("x", "Égale à", "Conakry")], build: (v) => `=COUNTIF(${c(v.a)},${crit(v.x)})` },
  { id: "countin", group: "Compter", title: "Compter les textes qui contiennent un mot", words: "nombre combien contient", fields: [F.col("a", "Colonne", "E"), F.text("x", "Mot recherché", "livré")], build: (v) => `=COUNTIF(${c(v.a)},${q(`*${v.x}*`)})` },
  { id: "unique", group: "Compter", title: "Compter les valeurs différentes", words: "nombre unique distinct sans doublon", fields: [F.range("a", "Plage", "D2:D100")], build: (v) => `=SUMPRODUCT((${v.a}<>"")/COUNTIF(${v.a},${v.a}&""))` },
  { id: "blank", group: "Compter", title: "Compter les cellules vides", words: "manquant nombre", fields: [F.range("a", "Plage", "B2:B100")], build: (v) => `=COUNTBLANK(${v.a})` },
  { id: "dup", group: "Compter", title: "Repérer les doublons", words: "double repete", fields: [F.col("a", "Colonne", "A"), F.cell("b", "Cellule à vérifier", "A2")], build: (v) => `=IF(COUNTIF(${c(v.a)},${v.b})>1,"Doublon","")` },
  { id: "xlookup", group: "Rechercher", title: "Rechercher une valeur dans un autre tableau", words: "recherchev recherchex prix correspondance trouver", fields: [F.cell("a", "Valeur cherchée", "A2"), F.col("b", "Colonne où chercher", "D"), F.col("d", "Colonne à renvoyer", "E")], build: (v) => `=IFERROR(INDEX(${c(v.d)},MATCH(${v.a},${c(v.b)},0)),"Introuvable")`, note: "Fonctionne dans toutes les versions d'Excel, même quand la colonne cherchée est à droite." },
  { id: "vlookup", group: "Rechercher", title: "RECHERCHEV classique", words: "vlookup prix", fields: [F.cell("a", "Valeur cherchée", "A2"), F.range("b", "Tableau", "$G$2:$I$100"), F.num("n", "Numéro de la colonne à renvoyer", "2")], build: (v) => `=VLOOKUP(${v.a},${v.b},${v.n},FALSE)` },
  { id: "if", group: "Conditions", title: "Afficher un résultat selon un seuil", words: "si superieur sinon condition", fields: [F.cell("a", "Cellule", "A1"), F.choice("op", "Comparaison", [[">", "supérieure à"], [">=", "supérieure ou égale à"], ["<", "inférieure à"], ["<=", "inférieure ou égale à"], ["=", "égale à"]]), F.num("n", "Seuil", "100"), F.text("x", "Si oui", "Élevé"), F.text("y", "Sinon", "Faible")], build: (v) => `=IF(${v.a}${v.op}${v.n},${crit(v.x)},${crit(v.y)})` },
  { id: "ifand", group: "Conditions", title: "Vérifier deux conditions à la fois", words: "si et", fields: [F.cell("a", "Première cellule", "A2"), F.text("x", "Égale à", "Actif"), F.cell("b", "Deuxième cellule", "B2"), F.num("n", "Supérieure à", "50"), F.text("y", "Si oui", "À relancer"), F.text("z", "Sinon", "OK")], build: (v) => `=IF(AND(${v.a}=${crit(v.x)},${v.b}>${v.n}),${crit(v.y)},${crit(v.z)})` },
  { id: "iferror", group: "Conditions", title: "Diviser sans erreur", words: "sierreur division zero", fields: [F.cell("a", "Numérateur", "B2"), F.cell("b", "Dénominateur", "C2")], build: (v) => `=IFERROR(${v.a}/${v.b},0)` },
  { id: "pct", group: "Pourcentages", title: "Évolution en pourcentage", words: "variation croissance hausse baisse progression", fields: [F.cell("a", "Ancienne valeur", "B2"), F.cell("b", "Nouvelle valeur", "B3")], build: (v) => `=IF(${v.a}=0,"",(${v.b}-${v.a})/${v.a})`, note: "Mettez ensuite la cellule au format Pourcentage." },
  { id: "share", group: "Pourcentages", title: "Part du total", words: "poids repartition proportion", fields: [F.cell("a", "Valeur", "B2"), F.range("b", "Toutes les valeurs", "$B$2:$B$100")], build: (v) => `=${v.a}/SUM(${v.b})`, note: "Mettez ensuite la cellule au format Pourcentage." },
  { id: "tax", group: "Pourcentages", title: "Ajouter la TVA", words: "taxe ttc ht prix", fields: [F.cell("a", "Montant hors taxe", "B2"), F.num("n", "Taux de TVA (%)", "18")], build: (v) => `=ROUND(${v.a}*(1+${v.n}/100),2)` },
  { id: "workdays", group: "Dates", title: "Jours ouvrés entre deux dates", words: "nombre delai travail", fields: [F.cell("a", "Date de début", "A2"), F.cell("b", "Date de fin", "B2")], build: (v) => `=NETWORKDAYS(${v.a},${v.b})` },
  { id: "age", group: "Dates", title: "Âge à partir de la date de naissance", words: "ans anciennete", fields: [F.cell("a", "Date de naissance", "B2")], build: (v) => `=DATEDIF(${v.a},TODAY(),"y")` },
  { id: "eom", group: "Dates", title: "Dernier jour du mois", words: "fin", fields: [F.cell("a", "Date", "A2")], build: (v) => `=EOMONTH(${v.a},0)` },
  { id: "edate", group: "Dates", title: "Ajouter des mois à une date", words: "echeance", fields: [F.cell("a", "Date", "A2"), F.num("n", "Nombre de mois", "3")], build: (v) => `=EDATE(${v.a},${v.n})` },
  { id: "late", group: "Dates", title: "Jours de retard", words: "echeance paiement facture", fields: [F.cell("a", "Date d'échéance", "C2")], build: (v) => `=MAX(0,TODAY()-${v.a})` },
  { id: "first", group: "Textes", title: "Extraire le premier mot", words: "prenom", fields: [F.cell("a", "Cellule", "A2")], build: (v) => `=IFERROR(LEFT(${v.a},FIND(" ",${v.a})-1),${v.a})` },
  { id: "join", group: "Textes", title: "Réunir prénom et nom", words: "concatener assembler fusionner", fields: [F.cell("a", "Première cellule", "A2"), F.cell("b", "Deuxième cellule", "B2")], build: (v) => `=TRIM(${v.a}&" "&${v.b})` },
  { id: "clean", group: "Textes", title: "Nettoyer un nom", words: "espaces majuscule", fields: [F.cell("a", "Cellule", "A2")], build: (v) => `=PROPER(TRIM(${v.a}))` },
  { id: "nospace", group: "Textes", title: "Supprimer tous les espaces", words: "enlever telephone", fields: [F.cell("a", "Cellule", "C2")], build: (v) => `=SUBSTITUTE(${v.a}," ","")` },
  { id: "replace", group: "Textes", title: "Remplacer un texte", words: "changer", fields: [F.cell("a", "Cellule", "A2"), F.text("x", "Remplacer", "-"), F.text("y", "Par", "/")], build: (v) => `=SUBSTITUTE(${v.a},${q(v.x)},${q(v.y)})` },
  { id: "pmt", group: "Finance", title: "Mensualité d'un prêt", words: "credit emprunt remboursement", fields: [F.cell("a", "Montant emprunté", "B1"), F.cell("b", "Taux annuel (en %)", "B2"), F.cell("d", "Durée en mois", "B3")], build: (v) => `=-PMT(${v.b}/12,${v.d},${v.a})`, note: "La cellule du taux doit être au format pourcentage, par exemple 12 %." },
  { id: "margin", group: "Finance", title: "Taux de marge", words: "benefice rentabilite cout", fields: [F.cell("a", "Prix de vente", "C2"), F.cell("b", "Coût", "D2")], build: (v) => `=IF(${v.a}=0,"",(${v.a}-${v.b})/${v.a})`, note: "Mettez ensuite la cellule au format Pourcentage." },
]
