# YOMIREPORT — Script de construction pour Claude Code
Version 1.0 · Plateforme SaaS d'audit, de nettoyage, d'analyse et de reporting des données

> **Comment utiliser ce document**
> 1. Crée un dossier vide `yomireport` et ouvre Claude Code dedans.
> 2. Donne-lui ce fichier en entier avec ce message :
>    « Lis ce document en entier. Commence par créer le fichier CLAUDE.md (section 2), puis exécute UNIQUEMENT la Phase 0. Arrête-toi à la fin de chaque phase, montre-moi ce qui a été fait et comment le tester, puis attends mon accord avant la phase suivante. »
> 3. À la fin de chaque phase, vérifie les « Critères de validation », puis réponds « Phase validée, passe à la suivante ».
> 4. Si Claude Code te pose une question (clés, comptes, choix), réponds-lui avant qu'il continue.

---

## 1. LE PROJET EN BREF

**YomiReport** est une plateforme SaaS qui transforme des fichiers de données bruts en **données propres, indicateurs, tableaux de bord et rapports**, en passant par :
1. un **audit exhaustif** de toutes les anomalies, de A à Z ;
2. un **plan de correction étape par étape**, validé par l'utilisateur ;
3. des **indicateurs et tableaux de bord** générés automatiquement, avec **comparaisons entre périodes** ;
4. des **rapports PDF et Excel** professionnels ;
5. un **assistant « mission »** : l'utilisateur pose une question ou décrit une mission, la plateforme livre immédiatement une réponse prête à l'emploi (chiffre expliqué, tableau, graphique, rapport, code).

- **Clients** : organisations francophones (ONG, entreprises, institutions) qui travaillent sur des données de **tous les domaines** : ventes, RH, finance, stocks et logistique, clients et marketing, suivi-évaluation de projets, santé, éducation, production.
- **Langue** : français uniquement en V1.
- **Nom** : **YomiReport** (un seul « m »).
- **Promesse** : « Déposez vos données. Recevez un fichier propre, vos indicateurs et votre rapport, en quelques minutes. »

---

## 2. LE FICHIER CLAUDE.md (à créer en premier, à la racine)

```markdown
# Règles du projet YomiReport

## Produit
- SaaS d'audit, de nettoyage, d'analyse et de reporting de données, multi-organisations.
- Interface 100 % en français, ton professionnel, clair, pédagogique. Aucun texte anglais visible par l'utilisateur.
- Tous domaines de données : ventes, RH, finance, stocks, clients, suivi-évaluation, santé, éducation, production.

## Architecture imposée (monorepo)
- apps/web : Next.js (App Router, dernière version stable), TypeScript strict, Tailwind CSS, shadcn/ui, lucide-react.
- services/engine : Python 3.12, FastAPI, pandas, DuckDB, pyarrow (Parquet), openpyxl, xlrd, charset-normalizer, ftfy, rapidfuzz, phonenumbers, email-validator, scipy, scikit-learn (détection d'anomalies), xlsxwriter, Jinja2 + WeasyPrint (PDF).
- Supabase (région Europe) : Postgres, Auth, Storage, Realtime, Row Level Security sur TOUTES les tables.
- IA : API Anthropic (Claude). Nom du modèle dans la variable d'environnement ANTHROPIC_MODEL, jamais en dur.
- Graphiques : Apache ECharts (echarts-for-react). Tableaux de données : TanStack Table avec virtualisation.
- Formulaires : zod + react-hook-form. Dates : date-fns, locale fr.

## Sécurité et confidentialité (non négociable)
- Chaque organisation ne voit QUE ses propres données. Toute table métier a une colonne organization_id et une politique RLS.
- Aucune clé secrète (service_role, ANTHROPIC_API_KEY, clés de paiement, ENGINE_SECRET) dans le code client ni dans Git.
- Le moteur Python n'est jamais appelé directement par le navigateur : uniquement par le serveur Next.js ou par la file de traitements, avec un secret partagé signé.
- L'IA ne reçoit JAMAIS de données personnelles brutes : seulement la structure, les statistiques agrégées et des exemples masqués.
- L'IA ne génère jamais de code exécuté tel quel sur le serveur. Elle produit des plans structurés (JSON validés par un schéma) que le moteur exécute avec des opérations connues.
- Données hébergées en Europe (RGPD).
- Ne rien déployer en production ni modifier une base de production sans l'accord explicite du propriétaire du projet.

## Méthode de travail
- Phase par phase. À la fin de chaque phase : résumé, comment tester, puis S'ARRÊTER et attendre l'accord.
- Ne jamais ajouter une fonctionnalité hors du cahier des charges. Proposer l'idée, ne pas la coder.
- Migrations SQL versionnées dans supabase/migrations. Tests automatisés pour le moteur (pytest) et pour les règles de sécurité.
- Noms en anglais dans le code, textes en français dans l'interface.
- Toujours gérer les états : chargement (squelettes), vide (message + action), erreur (message clair en français), traitement long (barre de progression).

## Design
- Premium, moderne, pensé pour la data. Inspiration : Linear, Vercel, Hex, Observable, Stripe Dashboard.
- Respecter le design system de la section 12 du script.
```

---

## 3. RÔLES ET ORGANISATION

### 3.1 Rôles

| Rôle | Portée | Droits |
|---|---|---|
| `super_admin` (propriétaire de la plateforme) | Toute la plateforme | Espace d'administration complet (section 10). Ne voit PAS le contenu des fichiers des clients. |
| `org_admin` | Son organisation | Tout dans son organisation : utilisateurs, abonnement, projets, données, réglages, rétention des données. |
| `analyst` | Son organisation | Importer, auditer, corriger, analyser, créer tableaux de bord et rapports, utiliser l'assistant. Pas de gestion des utilisateurs ni de l'abonnement. |
| `viewer` | Son organisation | Consulter les tableaux de bord et rapports, télécharger les rapports. Aucune modification. |

### 3.2 Structure
- **Organisation** → **Projets** (ex. « Ventes 2026 », « Enquête nutrition Kankan ») → **Jeux de données** → **Versions**.
- Une version = un état des données (brute, puis après chaque série de corrections). Stockée en Parquet. On peut consulter, comparer et restaurer n'importe quelle version.
- Un utilisateur peut appartenir à plusieurs organisations (sélecteur d'organisation en haut de l'interface).

---

## 4. IMPORT DES DONNÉES

- **Fichiers** : `.xlsx`, `.xls`, `.csv`, `.tsv`, `.txt` délimité.
  - Excel : liste des feuilles, choix d'une ou plusieurs feuilles (chaque feuille = un jeu de données, liées dans le même projet).
  - CSV : détection automatique de l'encodage (UTF-8, Latin-1, Windows-1252…), du séparateur (`,` `;` tabulation `|`), du séparateur décimal (`,` ou `.`), des guillemets.
- **Limites V1** : 50 Mo et ~500 000 lignes par fichier (valeurs réglables par formule d'abonnement).
- **Aperçu avant import** : 50 premières lignes, ligne d'en-tête détectée (modifiable), types détectés, nombre de lignes et colonnes, avertissements immédiats (cellules fusionnées, plusieurs tableaux sur la feuille).
- **KoboToolbox** (connexion directe) :
  - L'utilisateur renseigne l'adresse du serveur (`kf.kobotoolbox.org`, `eu.kobotoolbox.org` ou serveur personnalisé) et son jeton d'API (stocké chiffré).
  - Liste des formulaires, import des réponses, utilisation des libellés des questions et des choix (pas seulement des codes), gestion des groupes et des questions répétées (une table par groupe répété, liée par l'identifiant de soumission).
  - Bouton « Mettre à jour » : réimporte les nouvelles soumissions et rejoue la recette de nettoyage enregistrée (section 6.5).
- Le fichier brut est stocké chiffré dans Storage, converti en Parquet pour les traitements.

---

## 5. L'AUDIT EXHAUSTIF DES ANOMALIES (cœur du produit)

### 5.1 Fonctionnement
- L'audit démarre automatiquement après l'import, en arrière-plan, avec une barre de progression (temps réel via Supabase Realtime).
- Étape 1 : **profilage** de chaque colonne. Étape 2 : **détection de toutes les anomalies** du catalogue 5.3. Étape 3 : **rôle sémantique** de chaque colonne (section 5.4). Étape 4 : **score de qualité** et **rédaction des explications** par l'IA (à partir des statistiques, sans données personnelles).
- Résultat : un **rapport d'audit** consultable à l'écran et téléchargeable en PDF.

### 5.2 Ce que contient chaque anomalie
- Code (ex. `TYP-03`), famille, titre clair en français.
- Gravité : **bloquante** (empêche une analyse juste), **importante** (fausse les résultats), **mineure** (cosmétique).
- Colonne(s) concernée(s), nombre et pourcentage de lignes touchées.
- Jusqu'à 10 exemples (valeurs personnelles masquées si la colonne est sensible).
- Explication simple : ce qui ne va pas et pourquoi c'est un problème pour l'analyse.
- Correction(s) proposée(s) (section 6), avec l'effet attendu (« 1 248 dates seront converties, 12 resteront à vérifier »).
- Bouton « Voir les lignes » qui filtre la grille de données sur les lignes touchées.

### 5.3 Catalogue des contrôles (à implémenter en entier, chacun avec un test pytest)

**STR — Structure**
- STR-01 Ligne d'en-tête absente, décalée ou répartie sur plusieurs lignes.
- STR-02 Noms de colonnes vides, dupliqués, trop longs, avec caractères spéciaux ou espaces en début/fin.
- STR-03 Cellules fusionnées (Excel).
- STR-04 Lignes entièrement vides.
- STR-05 Colonnes entièrement vides.
- STR-06 Plusieurs tableaux sur une même feuille.
- STR-07 Lignes de totaux, sous-totaux ou de notes mélangées aux données.
- STR-08 Données « en largeur » qui devraient être « en longueur » (ex. colonnes Janv, Févr, Mars…) — suggestion de pivot.
- STR-09 Colonne constante (une seule valeur sur toutes les lignes).
- STR-10 Colonnes redondantes (identiques ou dérivées l'une de l'autre).

**TYP — Types de données**
- TYP-01 Nombres stockés en texte.
- TYP-02 Colonne au type mixte (nombres et texte mélangés).
- TYP-03 Dates dans plusieurs formats (JJ/MM/AAAA, MM/JJ/AAAA, AAAA-MM-JJ, texte « 12 janv. 2026 »…), avec détection des ambiguïtés jour/mois.
- TYP-04 Dates au format numéro de série Excel (ex. 45321).
- TYP-05 Séparateurs décimaux et de milliers incohérents (1.250,50 / 1,250.50 / 1 250,50).
- TYP-06 Symboles collés aux nombres (GNF, FCFA, $, €, %, kg).
- TYP-07 Booléens écrits de façons différentes (Oui/Non, O/N, 1/0, Vrai/Faux, Yes/No).
- TYP-08 Identifiants ou codes dont les zéros en tête ont été perdus (ex. code « 00123 » devenu 123).
- TYP-09 Nombres en notation scientifique (ex. téléphone 6.22E+08).

**MAN — Valeurs manquantes**
- MAN-01 Cellules vides (taux par colonne et par ligne).
- MAN-02 Faux vides : « NA », « N/A », « n.a. », « - », « -- », « néant », « aucun », « null », « ? », « inconnu », espaces seuls.
- MAN-03 Codes spéciaux utilisés comme « non-réponse » : 0, 99, 999, 9999, -1, 01/01/1900.
- MAN-04 Colonne majoritairement vide (> 50 %).
- MAN-05 Lignes majoritairement vides.
- MAN-06 Schéma de manques suspect (une colonne vide chaque fois qu'une autre a une valeur précise).

**DOU — Doublons**
- DOU-01 Lignes strictement identiques.
- DOU-02 Doublons sur l'identifiant (même ID, contenus différents).
- DOU-03 Quasi-doublons (rapidfuzz) : noms inversés, fautes, majuscules (« Mamadou Diallo » / « DIALLO Mamadou »).
- DOU-04 Doublons après normalisation (espaces, accents, casse).

**INC — Incohérences d'écriture**
- INC-01 Variantes d'une même modalité (« Conakry », « conakry », « CKY », « Conakri ») — regroupement proposé.
- INC-02 Espaces en début, en fin, ou doubles.
- INC-03 Casse incohérente.
- INC-04 Problèmes d'encodage et accents cassés (« Ã© » au lieu de « é ») — correction via ftfy.
- INC-05 Caractères invisibles ou non imprimables.
- INC-06 Libellés et codes mélangés dans une même colonne (« 1 » et « Masculin »).

**ABE — Valeurs aberrantes**
- ABE-01 Valeurs hors bornes plausibles selon le rôle de la colonne (âge < 0 ou > 120, pourcentage > 100, quantité négative, salaire négatif).
- ABE-02 Valeurs extrêmes statistiques (méthode de l'écart interquartile et score z robuste), affichées sur un graphique.
- ABE-03 Lignes atypiques sur plusieurs colonnes à la fois (Isolation Forest), présentées comme « à vérifier », jamais corrigées automatiquement.
- ABE-04 Dates futures ou trop anciennes pour le contexte.
- ABE-05 Pics ou trous anormaux dans une série temporelle (jours ou mois sans données).

**FMT — Formats invalides**
- FMT-01 Téléphones invalides ou non normalisés (phonenumbers, indicatifs africains et européens, défaut configurable +224).
- FMT-02 E-mails invalides.
- FMT-03 Identifiants ou codes ne respectant pas le motif dominant de la colonne (longueur, préfixe).
- FMT-04 Codes postaux, codes pays ou codes région invalides.
- FMT-05 Coordonnées GPS hors plage ou inversées (latitude/longitude).

**LOG — Règles logiques**
- LOG-01 Date de fin antérieure à la date de début (ou date de sortie avant date d'embauche).
- LOG-02 Total différent de la somme de ses parties.
- LOG-03 Incohérence entre colonnes liées (ex. sexe = homme et enceinte = oui ; âge = 8 et statut = marié).
- LOG-04 Montant ≠ quantité × prix unitaire.
- LOG-05 Âge calculé (depuis la date de naissance) différent de l'âge déclaré.
- LOG-06 Règles personnalisées créées par l'utilisateur (section 5.6).

**REL — Liens entre tables** (quand plusieurs jeux de données sont dans le même projet)
- REL-01 Clé étrangère orpheline (code produit, code région ou ID employé absent de la table de référence).
- REL-02 Clé de jointure non unique dans la table de référence.
- REL-03 Types de clés différents entre deux tables (texte d'un côté, nombre de l'autre).

**UNI — Unités et monnaies**
- UNI-01 Unités mélangées dans une colonne (kg / g / tonnes ; m / km).
- UNI-02 Monnaies mélangées (GNF, FCFA, USD, EUR).
- UNI-03 Ordres de grandeur incohérents (valeurs ×1 000 suspectes).

**PER — Données personnelles et sensibles**
- PER-01 Colonnes contenant des noms, prénoms, téléphones, e-mails, adresses, numéros d'identité.
- PER-02 Données sensibles (santé, religion, ethnie, statut VIH, handicap…) détectées par le nom de colonne et le contenu.
- PER-03 Texte libre pouvant contenir des informations personnelles.
- Action proposée : masquer, pseudonymiser (hachage), supprimer la colonne, ou garder en connaissance de cause. Alerte RGPD affichée.

### 5.4 Rôle sémantique des colonnes
- Pour chaque colonne, le moteur (heuristiques) puis l'IA (à partir du nom, du type et des statistiques) proposent un rôle : `identifiant`, `date`, `montant`, `quantite`, `prix_unitaire`, `pourcentage`, `categorie`, `region`, `ville`, `pays`, `sexe`, `age`, `date_naissance`, `telephone`, `email`, `nom_personne`, `produit`, `client`, `fournisseur`, `employe`, `departement`, `poste`, `salaire`, `date_embauche`, `date_sortie`, `statut`, `cible`, `realise`, `latitude`, `longitude`, `texte_libre`, `autre`.
- L'utilisateur confirme ou corrige en un écran. Ces rôles alimentent les contrôles, les indicateurs et l'assistant.
- Le domaine du jeu de données est aussi proposé (ventes, RH, finance, stocks, clients, suivi-évaluation, santé, éducation, production, autre) et modifiable.

### 5.5 Score de qualité
- Note sur 100, calculée sur 6 dimensions pondérées : **complétude, validité, unicité, cohérence, exactitude plausible, conformité structurelle**.
- Affichage : jauge principale, note par dimension, note par colonne (carte de chaleur), évolution du score après chaque série de corrections.

### 5.6 Règles personnalisées
- Éditeur sans code : « la colonne [Âge] doit être entre [0] et [120] », « si [Sexe] = [Homme] alors [Enceinte] = [Non] », « [Montant] = [Quantité] × [Prix] », « [Code] doit suivre le motif [3 lettres + 4 chiffres] », « [Date fin] ≥ [Date début] ».
- Option : écrire la règle en français (« le salaire doit être supérieur au SMIG ») → l'IA la traduit en règle structurée, que l'utilisateur valide.
- Les règles sont enregistrables au niveau du projet et réutilisables.

---

## 6. LE PLAN DE CORRECTION

### 6.1 Principes
- Le plan est proposé **dans le bon ordre** : 1. structure → 2. types → 3. valeurs manquantes → 4. écriture et normalisation → 5. doublons → 6. valeurs aberrantes et règles logiques → 7. données personnelles.
- **L'utilisateur valide toujours.** Pour chaque étape : Appliquer, Modifier les paramètres, Ignorer.
- Les corrections **sûres** (espaces, casse, encodage, formats de dates non ambigus, faux vides) peuvent être validées en un seul clic groupé « Appliquer les corrections sûres ».
- Chaque étape affiche un **avant / après** sur un échantillon et le nombre de lignes modifiées.
- Après application : nouvelle version des données, audit relancé, score mis à jour.

### 6.2 Catalogue des opérations de correction (chaque opération = une étape JSON exécutée par le moteur)
- Structure : `set_header_row`, `rename_columns`, `drop_rows`, `drop_empty_rows`, `drop_columns`, `fill_down_merged`, `split_tables`, `remove_total_rows`, `unpivot` (largeur → longueur), `pivot`.
- Types : `to_number` (gère décimales, milliers, symboles), `to_date` (formats précisés, ordre jour/mois choisi), `excel_serial_to_date`, `to_boolean` (table de correspondance), `to_text_keep_zeros` (zéros en tête), `fix_scientific_notation`.
- Manquants : `standardize_missing` (liste des faux vides → vide), `replace_sentinel` (99, 999… → vide), `impute` (moyenne, médiane, mode, valeur fixe, valeur précédente — avec avertissement clair que c'est une hypothèse), `flag_missing` (colonne indicatrice).
- Écriture : `trim`, `collapse_spaces`, `change_case`, `fix_encoding`, `remove_invisible_chars`, `map_values` (table de correspondance, ex. variantes → « Conakry »), `split_column`, `merge_columns`, `extract_pattern`.
- Doublons : `drop_exact_duplicates`, `resolve_id_duplicates` (garder la plus récente, la plus complète, ou choix manuel), `merge_fuzzy_duplicates` (groupes validés par l'utilisateur).
- Aberrants et règles : `flag_rows` (colonne « à vérifier »), `set_null_if`, `cap_values` (bornes), `fix_swapped_dates`, `recompute_column` (ex. montant = quantité × prix).
- Formats : `normalize_phone`, `normalize_email`, `pad_codes`.
- Unités et monnaies : `convert_units`, `convert_currency` (taux saisi par l'utilisateur, enregistré dans l'étape).
- Personnel : `mask_column`, `hash_column` (pseudonymisation avec sel par organisation), `drop_column`.
- Calcul : `derive_column` (formule guidée : opérations, conditions, dates, âge, tranches d'âge, mois, trimestre, année).

### 6.3 Cas qui demandent un choix humain
- Regroupement des variantes (INC-01) et des quasi-doublons (DOU-03) : la plateforme présente des groupes (« Ces 4 écritures désignent-elles Conakry ? ») avec cases à cocher, valeur cible modifiable, et option « tout accepter ».
- Dates ambiguës (03/04/2026) : choix de l'ordre jour/mois pour la colonne, avec aperçu.

### 6.4 Historique et annulation
- Chaque étape appliquée est listée dans l'historique (qui, quand, quoi, lignes touchées).
- Bouton « Annuler » sur la dernière étape, et « Restaurer cette version » sur n'importe quelle version.

### 6.5 Recettes réutilisables
- L'ensemble des étapes validées forme une **recette**, enregistrable avec un nom (« Nettoyage rapport ventes mensuel »).
- Une recette se rejoue sur un nouveau fichier de même structure (avec rapport des étapes qui n'ont pas pu s'appliquer), ou automatiquement lors d'une mise à jour KoboToolbox.

### 6.6 Export du script de nettoyage
- Chaque opération sait se traduire en code **Python (pandas)** et en code **R (tidyverse)**.
- Bouton « Exporter le script » : un fichier `.py` et un fichier `.R` commentés en français, qui reproduisent exactement la recette depuis le fichier brut.
- Test automatique : le script Python exporté, exécuté sur le fichier brut de démonstration, donne exactement le même résultat que la plateforme.

### 6.7 Export des données propres
- Excel (`.xlsx`, avec une feuille « Dictionnaire des données » : colonne, rôle, type, description, nombre de manquants) et CSV (UTF-8, séparateur au choix).

---

## 7. INDICATEURS, TABLEAUX DE BORD, COMPARAISONS

### 7.1 Indicateurs proposés automatiquement
- À partir des rôles des colonnes et du domaine, la plateforme propose une liste d'indicateurs pertinents, que l'utilisateur coche.
- Indicateurs génériques : nombre de lignes, effectifs, sommes, moyennes, médianes, minimum, maximum, pourcentages, répartitions par catégorie, évolutions dans le temps, taux de croissance.

### 7.2 Bibliothèques d'indicateurs par domaine
Chaque indicateur déclare les rôles de colonnes dont il a besoin ; il n'est proposé que si ces rôles existent.
- **Ventes et commercial** : chiffre d'affaires, nombre de ventes, panier moyen, quantités vendues, CA par produit / client / région / vendeur, top 10 produits et clients, croissance mensuelle, part de chaque catégorie, clients actifs, taux de réalisation des objectifs.
- **RH** : effectif total et par département / poste / sexe / tranche d'âge, ancienneté moyenne, embauches et départs, taux de rotation, masse salariale, salaire moyen et médian, écart salarial hommes-femmes, taux d'absentéisme (si données d'absence).
- **Finance et comptabilité** : recettes, dépenses, solde, marge, dépenses par poste et par période, budget vs réalisé, taux d'exécution budgétaire, créances et retards de paiement.
- **Stocks et logistique** : stock par article et par site, entrées et sorties, rotation des stocks, ruptures, valeur du stock, délais de livraison.
- **Clients et marketing** : nouveaux clients, clients récurrents, fréquence d'achat, segmentation simple (récence, fréquence, montant), répartition géographique.
- **Suivi-évaluation de projets (ONG)** : bénéficiaires atteints (désagrégés par sexe, âge, région), cible vs réalisé, taux de réalisation, taux de couverture, activités réalisées, progression par période.
- **Santé** : consultations, cas par pathologie, répartition par âge et sexe, taux de couverture vaccinale, évolution des cas.
- **Éducation** : effectifs par classe / niveau / sexe, taux de réussite, moyennes, taux d'abandon, taux de présence.
- **Production et opérations** : volumes produits, rendement, taux de rebut, production par site / ligne / équipe.

### 7.3 Indicateurs personnalisés
- Éditeur guidé sans code : choisir une mesure (somme, moyenne, compte, compte distinct, pourcentage, ratio entre deux mesures), un filtre, une désagrégation, une période.
- Option : décrire l'indicateur en français → l'IA propose la définition structurée, l'utilisateur valide.
- Unité, format (nombre, pourcentage, monnaie), cible éventuelle et seuils d'alerte (vert / orange / rouge).

### 7.4 Tableaux de bord
- Génération automatique d'un tableau de bord à partir des indicateurs choisis, puis personnalisation : glisser-déposer, redimensionner, ajouter, supprimer.
- Éléments : cartes de chiffres clés (avec variation vs période précédente), barres, barres empilées, courbes, aires, secteurs/anneaux (avec parcimonie), tableaux croisés, tableaux de données, cartes géographiques simples par région (si coordonnées ou régions reconnues), jauges de réalisation vs cible.
- Filtres globaux : période, catégories, régions, sexe, etc. Tous les éléments réagissent aux filtres.
- Export d'un graphique en PNG et de ses données en CSV.
- **Partage** : lien sécurisé en lecture seule (avec date d'expiration et option mot de passe), ou accès pour les utilisateurs `viewer`.

### 7.5 Comparaisons entre périodes
- Comparaison mois/mois, trimestre/trimestre, semestre/semestre, année/année, ou deux périodes libres.
- Pour chaque indicateur : valeur période A, valeur période B, écart absolu, écart en %, flèche et couleur.
- Comparaison entre deux versions ou deux fichiers de même structure (ex. rapport de janvier vs rapport de février).

---

## 8. RAPPORTS

### 8.1 Rapport PDF
- Mise en page professionnelle (WeasyPrint) : page de garde (logo de l'organisation, titre, période, date), sommaire, résumé exécutif, indicateurs clés, graphiques, tableaux, comparaisons, section qualité des données (score et principales corrections), annexes (dictionnaire des données, méthodologie).
- **Commentaires rédigés par l'IA** à partir des résultats agrégés (tendances, points forts, points d'attention), modifiables par l'utilisateur avant export.
- Charte de l'organisation : logo, couleur principale.

### 8.2 Rapport Excel
- Classeur structuré : feuille de synthèse, feuilles d'indicateurs (tableaux formatés), graphiques Excel natifs (xlsxwriter), données propres, dictionnaire des données.

### 8.3 Rapport d'audit
- PDF dédié à la qualité : score, anomalies par famille et gravité, corrections appliquées, étapes restantes.

### 8.4 Modèles de rapport
- Un rapport peut être enregistré comme modèle et regénéré en un clic sur une nouvelle période ou un nouveau fichier de même structure.

---

## 9. L'ASSISTANT « MISSION »

### 9.1 Ce que fait l'utilisateur
- Une zone de saisie disponible dans chaque projet : « Posez une question ou décrivez une mission ».
- Exemples affichés : « Quel est le chiffre d'affaires par région au T3, comparé au T2 ? », « Prépare ce fichier pour l'analyse », « Fais-moi le rapport mensuel des effectifs », « Quels produits ont baissé de plus de 10 % ? », « Combien de femmes de 15 à 49 ans ont été touchées par district ? ».

### 9.2 Comment ça fonctionne (sécurisé)
1. Le serveur envoie à l'IA : la question, le schéma du jeu de données (noms, types, rôles), des statistiques agrégées et des exemples **masqués**. Jamais les lignes brutes.
2. L'IA renvoie un **plan d'analyse structuré** (JSON validé par un schéma zod/pydantic) : filtres, regroupements, mesures, périodes, comparaisons, type de graphique, et/ou étapes de nettoyage du catalogue 6.2.
3. Le moteur Python **exécute le plan** avec DuckDB (requêtes construites et paramétrées par le moteur, jamais de SQL libre venu de l'IA).
4. L'IA reçoit uniquement le **résultat agrégé** et rédige l'explication en français.
5. Si la question est ambiguë, l'assistant pose UNE question de précision avec des choix cliquables.

### 9.3 Ce que l'utilisateur reçoit (réponse prête à l'emploi)
- Le chiffre clé expliqué en une ou deux phrases.
- Le tableau de résultats.
- Le graphique adapté.
- Selon la demande : un rapport PDF ou Excel généré, ou une recette de nettoyage prête à appliquer.
- Le **code de l'analyse** (Python et SQL) pour la reproduire.
- Boutons : « Ajouter au tableau de bord », « Ajouter au rapport », « Exporter ».
- La méthode utilisée (filtres, période, définition de l'indicateur), toujours visible, pour la transparence.

### 9.4 Historique et limites
- Historique des missions par projet.
- Chaque question consomme du quota IA (section 11). Le coût réel (jetons) est enregistré pour l'administrateur.

---

## 10. ESPACE SUPER-ADMIN (`/admin`)

- **Vue d'ensemble** : utilisateurs inscrits, organisations, actifs sur 7 et 30 jours, fichiers traités, lignes traitées, questions IA, revenus du mois, coût IA du mois, marge estimée. Graphiques d'évolution.
- **Utilisateurs** : nom, e-mail, organisation(s), rôle, date d'inscription, dernière connexion, nombre de connexions, statut. Actions : suspendre, réactiver, renvoyer l'invitation, réinitialiser le mot de passe.
- **Organisations** : formule, statut d'abonnement, date d'expiration, nombre d'utilisateurs, projets, jeux de données, stockage utilisé, consommation du mois par rapport aux limites. Actions : changer de formule, prolonger, suspendre, supprimer définitivement (avec double confirmation).
- **Utilisation détaillée** : par organisation et par utilisateur — imports, audits, corrections, rapports, questions IA, exports.
- **Coûts IA** : jetons et coût par organisation, par fonctionnalité (audit, assistant, rapports), alertes de dépassement.
- **Paiements** : liste des paiements, statut (en attente, confirmé, échoué, remboursé), validation manuelle des paiements Orange Money déclarés (section 11.3), revenus par mois et par formule.
- **Journal d'activité** : connexions, imports, exports, suppressions, changements de rôle, actions admin — filtrable et exportable en CSV.
- **Santé de la plateforme** : traitements en file, en cours, échoués, durée moyenne, erreurs récentes du moteur.
- **Réglages** : formules et limites, prix, durée d'essai, taux de change pour l'affichage des prix, messages d'annonce aux utilisateurs (bandeau), mode maintenance.
- **Confidentialité** : le super-admin ne voit jamais le contenu des fichiers des clients, seulement les métadonnées (noms de fichiers, tailles, nombres de lignes).

---

## 11. ABONNEMENTS, LIMITES ET PAIEMENT

### 11.1 Formules (valeurs dans une table de configuration modifiable depuis /admin)
| | Gratuit (essai) | Pro | Équipe |
|---|---|---|---|
| Durée | 14 jours | mensuel / annuel | mensuel / annuel |
| Utilisateurs | 1 | 3 | 10 |
| Fichiers importés / mois | 5 | 50 | 200 |
| Lignes max par fichier | 10 000 | 200 000 | 500 000 |
| Questions IA / mois | 20 | 300 | 1 500 |
| Stockage | 200 Mo | 5 Go | 25 Go |
| KoboToolbox | non | oui | oui |
| Export du script Python/R | non | oui | oui |
| Logo sur les rapports | non | oui | oui |
| Prix | 0 | à définir | à définir |

### 11.2 Limites
- Compteurs mensuels par organisation. Avertissement à 80 %, blocage doux à 100 % avec invitation à changer de formule.
- Les données ne sont jamais supprimées quand une limite est atteinte ou qu'un abonnement expire : passage en lecture seule pendant 30 jours, puis rappel avant suppression selon la politique de rétention.

### 11.3 Paiement par Orange Money
- Le propriétaire du projet souhaite encaisser par **Orange Money via un agrégateur de paiement** (nom indiqué par le propriétaire : « Cesario » — **demander la confirmation exacte du nom et la documentation de son API avant de coder l'intégration**).
- Coder le paiement derrière une **interface `PaymentProvider`** (créer un paiement, vérifier le statut, recevoir la notification/webhook), pour pouvoir brancher cet agrégateur ou un autre sans toucher au reste.
- **Mode manuel disponible dès la V1** (fonctionne sans agrégateur) : l'utilisateur choisit sa formule, voit le montant et le numéro Orange Money à payer, effectue le paiement, saisit la référence de transaction ; le super-admin valide dans /admin ; l'abonnement est activé.
- Orange Money ne permet généralement pas le prélèvement automatique : les abonnements sont **prépayés par période** (1 mois, 3 mois, 12 mois avec remise), avec rappels par e-mail 7 jours et 1 jour avant l'expiration.
- Facture PDF envoyée après chaque paiement confirmé. Prix affichés dans la monnaie configurée (GNF par défaut, XOF et EUR possibles).
- Les webhooks de paiement sont vérifiés (signature) et idempotents.

---

## 12. DESIGN SYSTEM — PREMIUM, MODERNE, PENSÉ POUR LA DATA

### 12.1 Identité
- Nom : **YomiReport**. Logo V1 : monogramme original (un « Y » stylisé formé de barres de graphique montantes) + mot « YomiReport ». SVG simple, élégant, lisible en petit.
- Ambiance : précision, confiance, clarté. Densité d'information maîtrisée, beaucoup d'air autour, chiffres mis en valeur.

### 12.2 Couleurs (tokens CSS, modes clair et sombre)
| Token | Clair | Sombre | Usage |
|---|---|---|---|
| `--background` | #F7F8FB | #0A0D14 | Fond |
| `--surface` | #FFFFFF | #11151F | Cartes, panneaux |
| `--surface-2` | #F1F3F8 | #171C28 | Zones secondaires, en-têtes de tableaux |
| `--border` | #E3E7EF | #232A3A | Bordures fines |
| `--text` | #0E1220 | #E6E9F2 | Texte |
| `--text-muted` | #5B6475 | #8C96AA | Texte secondaire |
| `--primary` | #4338CA (indigo) | #6366F1 | Actions principales, sélection |
| `--accent` | #0D9488 (sarcelle) | #2DD4BF | Données, succès de qualité, touches signature |
| `--severity-blocking` | #DC2626 | #F87171 | Anomalies bloquantes |
| `--severity-major` | #D97706 | #FBBF24 | Anomalies importantes |
| `--severity-minor` | #2563EB | #60A5FA | Anomalies mineures |
| `--success` | #059669 | #34D399 | Corrigé, validé |

- Palette des graphiques (8 couleurs distinctes, lisibles en clair et en sombre, accessibles aux daltoniens) : #4338CA, #0D9488, #D97706, #DB2777, #2563EB, #65A30D, #7C3AED, #475569.

### 12.3 Typographie
- Texte et titres : **Inter** (400, 500, 600, 700). Données, code et identifiants : **JetBrains Mono**. Chiffres : `tabular-nums`.
- Échelle : 12 / 13 (tableaux) / 14 (texte) / 16 / 20 / 24 / 32 px.

### 12.4 Mise en page
- **Ordinateur** : barre latérale gauche repliable (logo, sélecteur d'organisation, Projets, Assistant, Rapports, Réglages, Abonnement ; avatar en bas), en-tête avec fil d'Ariane, recherche (Ctrl+K) et bouton d'action principal.
- **Projet** : onglets « Données · Audit · Corrections · Indicateurs · Tableaux de bord · Rapports · Assistant · Historique ».
- **Grille de données** : style tableur moderne, virtualisée (fluide sur 500 000 lignes via pagination côté moteur), en-têtes de colonnes avec type (icône), rôle, mini-histogramme et taux de manquants ; cellules en anomalie soulignées de la couleur de gravité ; filtre, tri, recherche.
- **Écran d'audit** : en haut, jauge du score + 6 dimensions + compteurs par gravité ; à gauche, liste des anomalies groupées par famille (filtrables) ; à droite, détail de l'anomalie sélectionnée avec exemples, explication et bouton « Corriger ».
- **Écran de corrections** : plan d'étapes numérotées (style « checklist » élégante), avant/après, bouton « Appliquer les corrections sûres », progression du score en direct.
- **Assistant** : style conversation sobre, réponses en cartes riches (chiffre clé, graphique, tableau, boutons d'action), méthode repliable.
- **Téléphone** : consultation des tableaux de bord, rapports, audit et assistant ; l'import et les corrections lourdes sont optimisés pour ordinateur mais restent possibles.

### 12.5 Détails premium
- Rayons 12 px (cartes), 8 px (boutons, champs). Bordures fines, ombres très discrètes.
- Squelettes de chargement, états vides avec illustration sobre et action, toasts, micro-animations 150–200 ms.
- Barres de progression des traitements avec étapes nommées (« Lecture du fichier… Profilage des colonnes… Détection des doublons… »).
- Mode sombre complet, choix mémorisé.
- Accessibilité : contraste AA, focus visible, navigation clavier, labels partout.
- Formats : nombres `1 250 000`, décimales avec virgule `12,5 %`, dates `14 déc. 2026`.

---

## 13. PAGES PUBLIQUES
- `/` : page d'accueil marketing — héro (promesse + capture animée de l'audit), problème (« 80 % du temps d'un analyste passe à nettoyer des données »), les 5 piliers (audit, correction, indicateurs, rapports, assistant), démonstration visuelle avant/après, domaines couverts (ventes, RH, finance, stocks, ONG…), sécurité et confidentialité (hébergement en Europe, RGPD, l'IA ne voit pas vos données personnelles), formules et prix, FAQ, bouton « Essayer gratuitement » et « Demander une démo » (WhatsApp).
- `/tarifs`, `/securite`, `/connexion`, `/inscription`, `/mot-de-passe-oublie`, `/invitation/[token]`.
- `/conditions`, `/confidentialite`, `/accord-traitement-donnees` : modèles de pages légales clairement marqués « À faire relire par un juriste avant la mise en ligne ».
- `/partage/[token]` : tableau de bord ou rapport partagé en lecture seule.

---

## 14. BASE DE DONNÉES (Supabase / Postgres, région Europe)

### 14.1 Principes
- `id uuid default gen_random_uuid()`, `created_at`, `updated_at` (trigger) partout.
- Toute table métier a `organization_id` + RLS.
- Les données des clients (lignes) ne sont PAS dans Postgres : elles sont en Parquet dans Storage. Postgres contient les métadonnées, résultats d'audit, recettes, indicateurs, tableaux de bord, rapports.

### 14.2 Tables
- **profiles** : id (= auth.users), full_name, phone, is_super_admin, status (`actif`, `suspendu`), last_seen_at.
- **organizations** : name, slug, logo_url, brand_color, country, default_currency, data_retention_days (défaut 90 pour les fichiers bruts), status.
- **memberships** : user_id, organization_id, role (`org_admin`, `analyst`, `viewer`). Unique (user_id, organization_id).
- **invitations** : organization_id, email, role, token, expires_at, accepted_at.
- **projects** : organization_id, name, description, domain, created_by, archived.
- **datasets** : organization_id, project_id, name, source (`upload`, `kobo`), source_file_name, sheet_name, domain, current_version_id, row_count, column_count, quality_score, status (`import_en_cours`, `pret`, `erreur`).
- **dataset_versions** : organization_id, dataset_id, version_number, parent_version_id, storage_path (Parquet), row_count, column_count, quality_score, created_by, note.
- **columns** : organization_id, dataset_version_id, name, position, detected_type, semantic_role, role_confirmed, is_sensitive, profile jsonb (stats, histogramme, top valeurs, manquants).
- **audits** : organization_id, dataset_version_id, status, started_at, finished_at, quality_score, dimension_scores jsonb, summary jsonb.
- **anomalies** : organization_id, audit_id, code, family, severity, column_names text[], affected_rows int, affected_pct numeric, examples jsonb (masqués), explanation text, suggested_steps jsonb, status (`ouverte`, `corrigee`, `ignoree`).
- **custom_rules** : organization_id, project_id, name, definition jsonb, active.
- **recipes** : organization_id, project_id, name, steps jsonb, created_by.
- **transform_steps** : organization_id, dataset_id, from_version_id, to_version_id, operation, params jsonb, rows_affected, applied_by, applied_at, undone boolean.
- **indicators** : organization_id, project_id, name, domain, definition jsonb, unit, format, target, thresholds jsonb, is_auto.
- **dashboards** : organization_id, project_id, name, layout jsonb, filters jsonb, created_by.
- **dashboard_widgets** : organization_id, dashboard_id, type, config jsonb, position jsonb.
- **reports** : organization_id, project_id, name, type (`pdf`, `excel`, `audit`), template boolean, config jsonb, last_file_path, generated_at.
- **share_links** : organization_id, target_type, target_id, token, expires_at, password_hash, revoked.
- **missions** : organization_id, project_id, user_id, question, plan jsonb, result_summary jsonb, answer_text, status, tokens_in, tokens_out, cost_usd.
- **kobo_connections** : organization_id, server_url, api_token_encrypted, created_by.
- **jobs** : organization_id, type (`import`, `audit`, `transform`, `report`, `kobo_sync`, `mission`), payload jsonb, status (`en_attente`, `en_cours`, `termine`, `echoue`), progress int, step_label, error, started_at, finished_at.
- **usage_counters** : organization_id, period (AAAA-MM), files_imported, rows_processed, ai_questions, reports_generated, storage_bytes.
- **ai_usage** : organization_id, user_id, feature, model, tokens_in, tokens_out, cost_usd, created_at.
- **plans** : code, name, limits jsonb, price_monthly, price_quarterly, price_yearly, currency, active.
- **subscriptions** : organization_id, plan_code, status (`essai`, `actif`, `expire`, `suspendu`), current_period_start, current_period_end.
- **payments** : organization_id, plan_code, period_months, amount, currency, provider (`manuel`, `agregateur`), provider_reference, phone, status (`en_attente`, `confirme`, `echoue`, `rembourse`), validated_by, validated_at, invoice_path.
- **activity_log** : organization_id (nullable pour actions admin), user_id, action, entity, entity_id, ip_hash, details jsonb, created_at.
- **announcements** : message, level, starts_at, ends_at, active.

### 14.3 Sécurité (RLS)
- Fonctions `security definer` : `is_super_admin()`, `is_member(org_id)`, `has_org_role(org_id, roles[])`.
- Lecture : membre de l'organisation. Écriture : `org_admin` ou `analyst` selon la table. Gestion des membres, abonnement, rétention, suppression de projets : `org_admin` uniquement. `viewer` : lecture des tableaux de bord et rapports seulement.
- Tables d'administration (plans, announcements, ai_usage global) : super_admin.
- Storage : bucket `datasets` privé (chemins `{organization_id}/...`), bucket `reports` privé avec liens signés courts, bucket `branding` public pour les logos.
- Tests automatisés prouvant qu'un utilisateur de l'organisation A ne peut ni lire ni écrire quoi que ce soit de l'organisation B, et qu'un `viewer` ne peut rien modifier.

### 14.4 File de traitements
- Table `jobs` + worker Python qui récupère les tâches avec `FOR UPDATE SKIP LOCKED`, met à jour `progress` et `step_label` (affichés en temps réel via Realtime), gère les erreurs et les relances (3 tentatives).
- Pas de dépendance à un service de file externe en V1.

---

## 15. LE MOTEUR PYTHON (services/engine)

### 15.1 Organisation du code
```
services/engine/
  app/main.py              FastAPI (routes internes protégées par ENGINE_SECRET signé)
  app/worker.py            Worker de la file jobs
  app/io/                  lecture Excel/CSV/Kobo, écriture Parquet/Excel/CSV
  app/profiling/           profilage des colonnes, rôles sémantiques
  app/audit/checks/        un fichier par famille (structure.py, types.py, missing.py, duplicates.py, consistency.py, outliers.py, formats.py, logic.py, relations.py, units.py, personal.py)
  app/audit/score.py       score de qualité
  app/transforms/          une opération par fichier + registre + génération de code pandas/R
  app/indicators/          bibliothèques par domaine + exécution
  app/analysis/            exécution des plans d'analyse avec DuckDB
  app/reports/             gabarits Jinja2 + WeasyPrint, export xlsxwriter
  app/ai/                  appels à l'API Claude, construction des contextes masqués, schémas pydantic des plans
  app/privacy/             masquage, pseudonymisation
  tests/                   pytest, jeux de données de test avec anomalies injectées
```

### 15.2 Routes internes principales
`POST /preview`, `POST /import`, `POST /audit`, `POST /transform/preview`, `POST /transform/apply`, `POST /recipe/apply`, `POST /export/data`, `POST /export/script`, `POST /indicators/compute`, `POST /analysis/run`, `GET /data/page` (pagination, tri, filtres pour la grille), `POST /reports/generate`, `POST /kobo/forms`, `POST /kobo/sync`.

### 15.3 Performance
- DuckDB sur Parquet pour les calculs et la pagination. Échantillonnage pour les contrôles coûteux (quasi-doublons, Isolation Forest) au-delà de 100 000 lignes, en le signalant dans le rapport.
- Objectif : audit complet d'un fichier de 100 000 lignes × 30 colonnes en moins de 60 secondes.

---

## 16. DONNÉES DE DÉMONSTRATION

Créer un générateur (`services/engine/demo/generate.py`) de jeux de données **fictifs** avec un **manifeste des anomalies injectées** (fichier JSON listant chaque anomalie, sa colonne, ses lignes) :
1. **Ventes** — « Distribution Démo SARL » : 5 000 ventes, produits, clients, régions de Guinée, vendeurs, quantités, prix, montants. Anomalies : dates en 3 formats, montants en texte avec « GNF », doublons, variantes de villes, totaux faux, valeurs négatives.
2. **RH** — « Entreprise Démo » : 320 employés, départements, postes, sexe, dates de naissance, d'embauche et de sortie, salaires. Anomalies : sorties avant embauches, âges incohérents, salaires en notation scientifique, doublons de matricule, téléphones mal formés.
3. **Suivi-évaluation** — « ONG Démo Santé » : enquête de 2 000 ménages avec questions de type Kobo. Anomalies : 99 = non-réponse, « NA », sexe/grossesse incohérents, GPS inversés, colonnes vides, noms de bénéficiaires (données personnelles).
4. **Stocks** : 1 200 mouvements avec unités mélangées et codes articles orphelins par rapport à une table de référence (test des liens entre tables).

Test de qualité : l'audit doit retrouver **au moins 95 %** des anomalies du manifeste sur chaque jeu de démonstration. Ce test fait partie de la suite pytest.

---

## 17. PHASES DE CONSTRUCTION

> Claude Code : exécute une phase, puis ARRÊTE-TOI et attends l'accord.

### Phase 0 — Fondations
- Monorepo (`apps/web`, `services/engine`, `supabase/`), CLAUDE.md, README en français, `.env.example` (web et engine), `.gitignore`.
- Web : Next.js, Tailwind, shadcn/ui, polices, tokens clair/sombre, composants de base (Button, Input, Card, Badge, Tabs, Sheet, Dialog, Table, Toast, Skeleton, EmptyState, Progress, CommandPalette), layout de l'application, page d'accueil marketing (première version).
- Engine : FastAPI minimal, route `/health`, pytest configuré, Dockerfile.
- **Validation** : web et engine démarrent en local ; page d'accueil belle sur ordinateur et téléphone ; mode sombre ; `pytest` passe.

### Phase 1 — Base de données et sécurité
- Supabase (région Europe) connecté — demander les clés au propriétaire.
- Migrations de toutes les tables, fonctions RLS, politiques, buckets, tests d'isolation entre organisations et de droits par rôle.
- Seed : plans, un super-admin, une organisation de démonstration avec un `org_admin`, un `analyst`, un `viewer`.
- **Validation** : migrations OK, tests d'isolation et de rôles passés et montrés.

### Phase 2 — Comptes, organisations, projets
- Connexion, inscription (création d'organisation + essai Gratuit de 14 jours), mot de passe oublié, invitations, sélecteur d'organisation, menu filtré par rôle.
- Projets : créer, renommer, archiver, domaine.
- Réglages d'organisation : nom, logo, couleur, monnaie, rétention des données, utilisateurs.
- **Validation** : parcours inscription → création de projet → invitation d'un analyste et d'un lecteur ; le lecteur ne peut rien modifier.

### Phase 3 — Import, versions, grille de données, file de traitements
- Table `jobs` + worker + progression temps réel.
- Aperçu et import Excel/CSV (feuilles, en-tête, encodage, séparateurs), conversion Parquet, versions.
- Grille de données virtualisée avec pagination côté moteur, tri, filtres, recherche, en-têtes de colonnes enrichis.
- **Validation** : importer les 4 jeux de démonstration (dont un Excel à plusieurs feuilles et un CSV en Windows-1252 avec `;`), naviguer fluidement dans 500 000 lignes.

### Phase 4 — Profilage et audit exhaustif
- Profilage, rôles sémantiques (heuristiques + IA) avec écran de confirmation, détection du domaine.
- Implémentation de **tout** le catalogue 5.3, chaque contrôle avec son test.
- Score de qualité, écran d'audit, « Voir les lignes », explications IA (contexte masqué), règles personnalisées, rapport d'audit PDF.
- **Validation** : test des 95 % sur les jeux de démonstration réussi ; l'écran d'audit est clair, beau et rapide ; aucune donnée personnelle brute dans les appels à l'IA (le montrer avec un journal de test).

### Phase 5 — Plan de correction, recettes, export du script
- Catalogue complet des opérations 6.2 avec aperçu avant/après, application, nouvelle version, audit relancé.
- Corrections sûres groupées, regroupement des variantes et quasi-doublons, dates ambiguës.
- Historique, annuler, restaurer une version, recettes enregistrées et rejouées.
- Export des données propres (Excel avec dictionnaire, CSV), export du script Python et R + test d'équivalence.
- **Validation** : faire passer le jeu « Ventes » d'un score d'environ 50 à plus de 95 ; rejouer la recette sur un second fichier de même structure ; le script Python exporté reproduit le même résultat.

### Phase 6 — KoboToolbox
- Connexion (serveur + jeton chiffré), liste des formulaires, import avec libellés, groupes répétés, mise à jour avec rejeu de la recette.
- **Validation** : avec un compte Kobo de test fourni par le propriétaire, importer un formulaire et le mettre à jour.

### Phase 7 — Indicateurs, tableaux de bord, comparaisons
- Bibliothèques d'indicateurs par domaine, proposition automatique, indicateurs personnalisés (éditeur + description en français via l'IA), cibles et seuils.
- Tableaux de bord générés puis personnalisables, filtres globaux, exports PNG/CSV, partage sécurisé.
- Comparaisons entre périodes et entre versions/fichiers.
- **Validation** : un tableau de bord Ventes et un tableau de bord RH générés automatiquement à partir des démos, avec comparaison T3 vs T2.

### Phase 8 — Rapports
- Rapport PDF (gabarit premium, commentaires IA modifiables, charte de l'organisation), rapport Excel avec graphiques natifs, modèles regénérables.
- **Validation** : générer le rapport mensuel Ventes en PDF et Excel ; regénérer le modèle sur une autre période en un clic ; le PDF est d'une qualité présentable à un directeur ou un bailleur.

### Phase 9 — Assistant « mission »
- Interface conversationnelle, plans structurés validés, exécution DuckDB, réponses riches, question de précision, code exporté, ajout au tableau de bord / rapport, historique, quotas.
- **Validation** : répondre correctement à 10 questions types sur les jeux de démonstration (liste à préparer avec le propriétaire), dont « Prépare ce fichier pour l'analyse » et une comparaison de périodes ; aucune donnée personnelle envoyée à l'IA.

### Phase 10 — Espace super-admin
- Toutes les vues de la section 10, journal d'activité, coûts IA, santé de la plateforme, annonces, mode maintenance.
- **Validation** : le super-admin voit précisément qui utilise la plateforme, combien, et ce que cela coûte, sans jamais voir le contenu des fichiers.

### Phase 11 — Abonnements, limites, paiement
- Formules configurables, compteurs et limites, lecture seule à l'expiration.
- Interface `PaymentProvider`, mode manuel Orange Money (déclaration + validation admin), factures PDF, rappels d'expiration.
- Intégration de l'agrégateur seulement après confirmation de son nom exact et réception de sa documentation.
- **Validation** : parcours complet « essai → choix Pro → paiement Orange Money déclaré → validation admin → abonnement actif → facture reçue ».

### Phase 12 — Confidentialité, pages publiques, finitions
- Rétention et suppression automatique des fichiers bruts, suppression complète d'une organisation, export de toutes ses données.
- Pages publiques et légales (modèles à faire relire par un juriste), page sécurité.
- Recherche globale, relecture de tous les textes, états vides et erreurs partout, accessibilité, performance (Lighthouse ≥ 90 sur la page d'accueil).
- **Validation** : revue complète avec le propriétaire, sur ordinateur et téléphone.

### Phase 13 — Mise en ligne
- GitHub, Vercel (web), hébergeur européen pour le moteur (ex. Render région Francfort ou Scaleway Paris — proposer et laisser choisir), Supabase de production (région Europe) séparé du développement, variables d'environnement, sauvegardes, surveillance des erreurs.
- **Ne déployer qu'après accord explicite.**
- **Validation** : plateforme en ligne, démo prête, compte super-admin opérationnel.

---

## 18. CRITÈRES DE QUALITÉ GLOBAUX
- Isolation totale entre organisations (testée).
- Audit : ≥ 95 % des anomalies injectées retrouvées sur les jeux de démonstration.
- Aucune correction appliquée sans validation de l'utilisateur.
- Toute transformation est traçable, annulable, et reproductible par le script exporté.
- Aucune donnée personnelle brute envoyée à l'IA (testé).
- Aucun texte anglais visible par l'utilisateur.
- Chaque traitement long affiche sa progression ; chaque erreur s'explique en français avec une action possible.
- Le design est cohérent sur toutes les pages, en clair comme en sombre.

---

## 19. HORS V1 (ne PAS coder, pour mémoire)
Connexions Google Sheets et bases de données (PostgreSQL, MySQL, SQL Server), autres outils de collecte (ODK, SurveyCTO), mises à jour et rapports planifiés automatiquement, interface en anglais, application mobile, collaboration en temps réel, paiement par carte, marque blanche pour les cabinets, API publique.
