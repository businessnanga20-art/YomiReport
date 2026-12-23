import Link from "next/link"

import { LegalDocument, type LegalSection } from "@/components/marketing/legal-document"
import { LEGAL } from "@/components/marketing/legal-identity"
import { publicPageMetadata } from "@/components/marketing/site-config"

export const metadata = publicPageMetadata({
  title: "Accord de traitement des données",
  description:
    "Accord de traitement des données (article 28 du RGPD) entre YomiReport, sous-traitant, et les organisations clientes, responsables du traitement.",
  path: "/accord-traitement-donnees",
})

const SECTIONS: LegalSection[] = [
  {
    id: "parties",
    title: "Parties et objet",
    content: (
      <>
        <p>
          Le présent accord (l&apos;« Accord ») est conclu entre l&apos;organisation cliente
          (le « Responsable du traitement ») et <strong>{LEGAL.editor}</strong>, {LEGAL.address}
          (le « Sous-traitant »), éditeur du service YomiReport.
        </p>
        <p>
          Il fait partie intégrante des{" "}
          <Link href="/conditions" className="text-primary underline-offset-4 hover:underline">
            conditions d&apos;utilisation
          </Link>{" "}
          et précise les conditions dans lesquelles le Sous-traitant traite, pour le compte du
          Responsable du traitement, les données personnelles contenues dans les fichiers importés,
          conformément à l&apos;article 28 du Règlement général sur la protection des données (RGPD).
        </p>
      </>
    ),
  },
  {
    id: "description",
    title: "Description du traitement",
    content: (
      <ul>
        <li><strong>Nature et finalité</strong> : stockage, audit de qualité, correction, calcul d&apos;indicateurs, production de tableaux de bord et de rapports, à la demande du Responsable du traitement.</li>
        <li><strong>Catégories de personnes concernées</strong> : déterminées par le Responsable du traitement (par exemple clients, salariés, bénéficiaires, patients, élèves).</li>
        <li><strong>Catégories de données</strong> : celles contenues dans les fichiers importés, pouvant inclure des données d&apos;identification, de contact et, le cas échéant, des données sensibles (santé, par exemple).</li>
        <li><strong>Durée</strong> : la durée de l&apos;abonnement, augmentée des délais de conservation prévus à l&apos;article « Fin du traitement ».</li>
      </ul>
    ),
  },
  {
    id: "obligations",
    title: "Obligations du Sous-traitant",
    content: (
      <>
        <p>Le Sous-traitant s&apos;engage à :</p>
        <ul>
          <li>traiter les données uniquement sur instruction documentée du Responsable du traitement, y compris les actions réalisées par ses utilisateurs dans le Service ;</li>
          <li>garantir la confidentialité des données et soumettre les personnes autorisées à une obligation de confidentialité ;</li>
          <li>ne pas consulter le contenu des fichiers, sauf demande expresse du Responsable du traitement pour une assistance ;</li>
          <li>ne transmettre aucune donnée personnelle brute au fournisseur d&apos;intelligence artificielle : seuls la structure des fichiers, des statistiques agrégées et des exemples masqués lui sont communiqués ;</li>
          <li>aider le Responsable du traitement à répondre aux demandes d&apos;exercice des droits des personnes concernées et à réaliser, le cas échéant, une analyse d&apos;impact.</li>
        </ul>
      </>
    ),
  },
  {
    id: "mesures",
    title: "Mesures de sécurité",
    content: (
      <ul>
        <li>Isolation des données de chaque organisation par des règles de sécurité au niveau des lignes sur toutes les tables, vérifiées par des tests automatisés.</li>
        <li>Hébergement des données dans l&apos;Union européenne (région de Francfort).</li>
        <li>Chiffrement des communications (TLS) et des fichiers stockés.</li>
        <li>Gestion des accès par rôle (administrateur, analyste, lecteur) et journal d&apos;activité.</li>
        <li>Moteur de traitement protégé par un secret partagé : les demandes de traitement qui ne viennent pas des serveurs du Service sont refusées.</li>
        <li>Version de démonstration : aucune sauvegarde automatique n&apos;est en place à ce jour. Conservez une copie de vos fichiers d&apos;origine.</li>
      </ul>
    ),
  },
  {
    id: "sous-traitance",
    title: "Sous-traitants ultérieurs",
    content: (
      <>
        <p>
          Le Responsable du traitement autorise le recours aux sous-traitants ultérieurs listés
          ci-dessous. Le Sous-traitant informe le Responsable du traitement de tout changement envisagé,
          qui dispose de 30 jours pour s&apos;y opposer.
        </p>
        <ul>
          <li>Supabase — base de données, authentification et stockage — Union européenne (Francfort).</li>
          <li>Render — moteur de traitement des données — Union européenne (Francfort).</li>
          <li>Vercel — hébergement de l&apos;application web — exécution dans l&apos;Union européenne (Francfort).</li>
          <li>Anthropic — intelligence artificielle (pas encore activée), sans données personnelles brutes — États-Unis (clauses contractuelles types).</li>
        </ul>
      </>
    ),
  },
  {
    id: "violation",
    title: "Violation de données",
    content: (
      <p>
        Le Sous-traitant notifie au Responsable du traitement toute violation de données personnelles
        dans un délai maximal de 48 heures après en avoir pris connaissance, avec les informations
        utiles pour lui permettre, le cas échéant, de notifier l&apos;autorité de contrôle et les
        personnes concernées.
      </p>
    ),
  },
  {
    id: "fin",
    title: "Fin du traitement",
    content: (
      <p>
        Le Responsable du traitement peut exporter ses données à tout moment. Les fichiers bruts sont
        supprimés automatiquement à l&apos;issue de la durée de conservation choisie (90 jours par
        défaut). À la fin de l&apos;abonnement, l&apos;espace passe en lecture seule pendant 30 jours,
        puis les données sont supprimées après rappel, sauf obligation légale de conservation.
      </p>
    ),
  },
  {
    id: "audit",
    title: "Documentation et audit",
    content: (
      <p>
        Le Sous-traitant met à disposition du Responsable du traitement la documentation nécessaire
        pour démontrer le respect de ses obligations et permet la réalisation d&apos;audits, dans des
        conditions raisonnables définies d&apos;un commun accord.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact",
    content: (
      <p>
        Pour toute question relative à cet Accord : <strong>{LEGAL.email}</strong> — {LEGAL.address}.
      </p>
    ),
  },
]

export default function DataProcessingAgreementPage() {
  return (
    <LegalDocument
      title="Accord de traitement des données"
      intro={
        <p>
          Votre organisation reste maître de ses données. Cet accord précise ce que YomiReport fait —
          et ne fait pas — des données contenues dans vos fichiers.
        </p>
      }
      sections={SECTIONS}
    />
  )
}
