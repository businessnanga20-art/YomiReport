# Règles du projet YomiReport

> Cahier des charges complet : `docs/YomiReport-Script-Claude-Code.md`.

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
- Phase par phase. Depuis le 17/12/2026, le propriétaire a demandé d'enchaîner toutes les phases sans s'arrêter, et d'être prévenu uniquement quand le projet est prêt à être mis en ligne sur Vercel (ne poser que les questions réellement nécessaires). La mise en ligne reste décidée et guidée par lui.
- Ne jamais ajouter une fonctionnalité hors du cahier des charges. Proposer l'idée, ne pas la coder.
- Migrations SQL versionnées dans supabase/migrations. Tests automatisés pour le moteur (pytest) et pour les règles de sécurité.
- Noms en anglais dans le code, textes en français dans l'interface.
- Toujours gérer les états : chargement (squelettes), vide (message + action), erreur (message clair en français), traitement long (barre de progression).

## Design
- Premium, moderne, pensé pour la data. Inspiration : Linear, Vercel, Hex, Observable, Stripe Dashboard.
- Respecter le design system de la section 12 du script.

## État d'avancement
- [x] Phase 0 — Fondations
- [x] Phase 1 — Base de données et sécurité (projet Supabase efkdbckbmazptjwtfgrw, Francfort)
- [x] Phase 2 — Comptes, organisations, projets
- [x] Phase 3 — Import, versions, grille de données, file de traitements (worker : `python -m app.worker` dans services/engine)
- [x] Phases 4 à 12 — audit, corrections, Kobo, indicateurs et tableaux de bord, rapports, assistant, super-admin, abonnements, confidentialité (20/12/2026)
- [x] Ajouts après comparaison avec Better Analyst (24/12/2026, demandés par le propriétaire) : présentations PowerPoint, découvertes automatiques, alertes sur indicateurs, Google Sheets
- [x] Autres fonctionnalités de Better Analyst (24/12/2026, demandées par le propriétaire) : boîte à outils, récits, sources externes, tâches programmées, agents et contexte métier, commentaires, notifications, projets privés, historique, charte, intégration sur un autre site. En ligne depuis le 24/12/2026.
- [x] Connecteurs et agents enrichis (24/12/2026, demandés par le propriétaire) : galerie de 25 connecteurs, modèles d'agents, agents d'appui, contexte par agent, page publique `/connecteurs`. En ligne depuis le 24/12/2026.
- [x] Qualité « direction » (24/12/2026, demandée par le propriétaire) : tous les modèles de graphiques avec choix automatique, nettoyage rapide (vides, doublons, renommage), tableau de bord précédé de sa présentation (contexte, données, problèmes, solutions, essentiel), rapports réécrits. Prêt et testé en local, PAS encore en ligne.
- [ ] Phase 13 — Mise en ligne : guide prêt dans `docs/MISE-EN-LIGNE.md`, décidée et menée par le propriétaire
