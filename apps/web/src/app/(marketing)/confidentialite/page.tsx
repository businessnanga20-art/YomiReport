import Link from "next/link"

import { LegalDocument, type LegalSection } from "@/components/marketing/legal-document"
import { publicPageMetadata } from "@/components/marketing/site-config"

export const metadata = publicPageMetadata({
  title: "Politique de confidentialité",
  description:
    "Comment YomiReport collecte, utilise et protège les données personnelles de ses utilisateurs, conformément au RGPD.",
  path: "/confidentialite",
})

const SECTIONS: LegalSection[] = [
  {
    id: "responsable",
    title: "Responsable du traitement",
    content: (
      <>
        <p>
          Le responsable du traitement des données personnelles des utilisateurs du Service est{" "}
          <strong>[Raison sociale]</strong>, [forme juridique], [Adresse] (« nous »).
        </p>
        <p>
          Délégué à la protection des données ou référent : <strong>[Contact DPO]</strong>.
        </p>
        <p>
          Cette politique concerne les données des utilisateurs (comptes, facturation, utilisation).
          Pour les données contenues dans les fichiers importés par les organisations clientes, nous
          agissons en tant que sous-traitant : voir l&apos;
          <Link href="/accord-traitement-donnees" className="text-primary underline-offset-4 hover:underline">
            accord de traitement des données
          </Link>
          .
        </p>
      </>
    ),
  },
  {
    id: "donnees",
    title: "Données collectées",
    content: (
      <ul>
        <li><strong>Compte</strong> : nom, adresse e-mail, téléphone (facultatif), mot de passe (stocké sous forme chiffrée irréversible).</li>
        <li><strong>Organisation</strong> : nom, pays, monnaie, logo, membres et rôles.</li>
        <li><strong>Facturation</strong> : formule, montants, numéro de téléphone utilisé pour le paiement, référence de transaction, factures.</li>
        <li><strong>Utilisation</strong> : journal d&apos;activité (connexions, imports, exports, suppressions), compteurs de consommation, adresse IP sous forme pseudonymisée.</li>
        <li><strong>Assistance</strong> : contenu des échanges lorsque vous nous contactez.</li>
      </ul>
    ),
  },
  {
    id: "finalites",
    title: "Finalités et bases légales",
    content: (
      <ul>
        <li>Fournir le Service, gérer les comptes et les organisations — <strong>exécution du contrat</strong>.</li>
        <li>Facturer et tenir la comptabilité — <strong>obligation légale</strong>.</li>
        <li>Sécuriser la plateforme, prévenir la fraude, tenir le journal d&apos;activité — <strong>intérêt légitime</strong>.</li>
        <li>Mesurer l&apos;usage et améliorer le Service à partir de statistiques agrégées — <strong>intérêt légitime</strong>.</li>
        <li>Vous envoyer des rappels d&apos;échéance et des informations sur le Service — <strong>exécution du contrat</strong> ; toute communication commerciale non liée au Service — <strong>consentement</strong>.</li>
      </ul>
    ),
  },
  {
    id: "ia",
    title: "Intelligence artificielle",
    content: (
      <>
        <p>
          L&apos;assistant de YomiReport s&apos;appuie sur un fournisseur de modèles d&apos;intelligence
          artificielle ([nom du fournisseur, par exemple Anthropic]). Par conception, ce fournisseur{" "}
          <strong>ne reçoit jamais les lignes de vos fichiers ni de données personnelles brutes</strong> :
          seulement la structure des fichiers (noms et types de colonnes), des statistiques agrégées,
          des exemples masqués et votre question.
        </p>
        <p>
          Vos données ne sont pas utilisées pour entraîner des modèles d&apos;intelligence artificielle.
          [À vérifier au regard des conditions contractuelles du fournisseur retenu.]
        </p>
      </>
    ),
  },
  {
    id: "destinataires",
    title: "Destinataires et sous-traitants",
    content: (
      <>
        <p>
          Vos données sont accessibles aux seules personnes habilitées de notre équipe et de votre
          organisation, selon les rôles attribués. Nous faisons appel aux sous-traitants suivants :
        </p>
        <ul>
          <li>Hébergement de la base de données, de l&apos;authentification et des fichiers : Supabase — Union européenne (Francfort).</li>
          <li>Hébergement de l&apos;application web : Vercel — exécution dans l&apos;Union européenne (Francfort).</li>
          <li>Moteur de traitement des données : [Render (Francfort) ou Scaleway (Paris), selon l&apos;hébergeur retenu] — Union européenne.</li>
          <li>Intelligence artificielle : Anthropic — États-Unis ; ne reçoit que la structure des fichiers, des statistiques agrégées et des exemples masqués, jamais de données personnelles brutes.</li>
          <li>Paiement : [agrégateur Orange Money à préciser].</li>
          <li>Envoi d&apos;e-mails : [prestataire à préciser].</li>
        </ul>
      </>
    ),
  },
  {
    id: "transferts",
    title: "Transferts hors de l'Union européenne",
    content: (
      <p>
        Les données des fichiers sont hébergées dans l&apos;Union européenne. Lorsqu&apos;un
        sous-traitant est situé hors de l&apos;Union européenne, le transfert est encadré par des
        garanties appropriées (clauses contractuelles types de la Commission européenne ou décision
        d&apos;adéquation). C&apos;est le cas du service d&apos;intelligence artificielle (Anthropic, États-Unis), qui ne reçoit jamais de données personnelles brutes. [Liste des transferts à vérifier.]
      </p>
    ),
  },
  {
    id: "conservation",
    title: "Durées de conservation",
    content: (
      <ul>
        <li>Données de compte : pendant toute la durée d&apos;utilisation du Service, puis [durée] après la fermeture du compte.</li>
        <li>Fichiers bruts importés : supprimés automatiquement après la durée choisie par l&apos;organisation (90 jours par défaut).</li>
        <li>Données d&apos;une organisation dont l&apos;abonnement a expiré : lecture seule pendant 30 jours, puis suppression après rappel.</li>
        <li>Factures et pièces comptables : [durée légale applicable].</li>
        <li>Journal d&apos;activité : [durée à préciser, par exemple 12 mois].</li>
      </ul>
    ),
  },
  {
    id: "securite",
    title: "Sécurité",
    content: (
      <p>
        Nous appliquons des mesures techniques et organisationnelles adaptées : isolation stricte de
        chaque organisation au niveau de la base de données, chiffrement en transit et au repos,
        gestion des droits par rôle, journal d&apos;activité, liens de téléchargement à durée de vie
        courte. Le détail figure sur la page{" "}
        <Link href="/securite" className="text-primary underline-offset-4 hover:underline">
          Sécurité
        </Link>
        .
      </p>
    ),
  },
  {
    id: "droits",
    title: "Vos droits",
    content: (
      <>
        <p>
          Vous disposez d&apos;un droit d&apos;accès, de rectification, d&apos;effacement, de
          limitation, d&apos;opposition et de portabilité de vos données, ainsi que du droit de définir
          des directives relatives à leur sort après votre décès.
        </p>
        <p>
          Pour les exercer, écrivez à <strong>[Contact DPO]</strong>. Vous pouvez également introduire
          une réclamation auprès de l&apos;autorité de protection des données compétente ([CNIL ou
          autorité nationale à préciser]).
        </p>
      </>
    ),
  },
  {
    id: "cookies",
    title: "Cookies",
    content: (
      <p>
        YomiReport utilise uniquement les cookies et le stockage local strictement nécessaires au
        fonctionnement du Service (maintien de la session, préférence d&apos;affichage clair ou
        sombre). Aucun cookie publicitaire n&apos;est déposé. [À mettre à jour si un outil de mesure
        d&apos;audience est ajouté.]
      </p>
    ),
  },
  {
    id: "modifications",
    title: "Modifications",
    content: (
      <p>
        Nous pouvons faire évoluer cette politique. En cas de changement important, les utilisateurs
        sont informés par e-mail ou dans l&apos;application avant son entrée en vigueur.
      </p>
    ),
  },
]

export default function PrivacyPage() {
  return (
    <LegalDocument
      title="Politique de confidentialité"
      intro={
        <p>
          Nous traitons vos données personnelles avec le même soin que vos fichiers : le minimum
          nécessaire, hébergé en Europe, jamais revendu.
        </p>
      }
      sections={SECTIONS}
    />
  )
}
