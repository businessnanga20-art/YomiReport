import Link from "next/link"

import { LegalDocument, type LegalSection } from "@/components/marketing/legal-document"
import { publicPageMetadata } from "@/components/marketing/site-config"

export const metadata = publicPageMetadata({
  title: "Conditions d'utilisation",
  description:
    "Conditions générales d'utilisation du service YomiReport : accès, comptes, abonnements, données, responsabilités.",
  path: "/conditions",
})

const SECTIONS: LegalSection[] = [
  {
    id: "objet",
    title: "Objet et acceptation",
    content: (
      <>
        <p>
          Les présentes conditions générales d&apos;utilisation (les « Conditions ») encadrent
          l&apos;accès et l&apos;utilisation du service en ligne YomiReport (le « Service »), édité
          par <strong>[Raison sociale]</strong>, [forme juridique] au capital de [montant], immatriculée
          sous le numéro [numéro RCCM / RCS], dont le siège est situé [Adresse] (l&apos;« Éditeur »).
        </p>
        <p>
          En créant un compte ou en utilisant le Service, l&apos;utilisateur accepte sans réserve les
          présentes Conditions. Si l&apos;utilisateur agit pour le compte d&apos;une organisation, il
          déclare disposer du pouvoir de l&apos;engager.
        </p>
      </>
    ),
  },
  {
    id: "service",
    title: "Description du Service",
    content: (
      <>
        <p>
          YomiReport permet d&apos;importer des fichiers de données, d&apos;en réaliser un audit
          qualité, d&apos;appliquer des corrections validées par l&apos;utilisateur, de calculer des
          indicateurs, de construire des tableaux de bord et de produire des rapports. Un assistant
          fondé sur l&apos;intelligence artificielle aide l&apos;utilisateur à formuler ses analyses.
        </p>
        <p>
          Les résultats produits par le Service, y compris ceux proposés par l&apos;assistant, sont
          des aides à la décision. L&apos;utilisateur reste seul responsable de leur vérification et de
          l&apos;usage qu&apos;il en fait.
        </p>
      </>
    ),
  },
  {
    id: "comptes",
    title: "Comptes, organisations et rôles",
    content: (
      <>
        <p>
          L&apos;accès au Service nécessite un compte personnel. L&apos;utilisateur s&apos;engage à
          fournir des informations exactes et à garder ses identifiants confidentiels. Toute action
          réalisée depuis son compte est réputée effectuée par lui.
        </p>
        <p>
          Les comptes sont rattachés à une ou plusieurs organisations. L&apos;administrateur de
          l&apos;organisation attribue les rôles (administrateur, analyste, lecteur) et répond de
          l&apos;usage du Service par les membres qu&apos;il invite.
        </p>
      </>
    ),
  },
  {
    id: "abonnements",
    title: "Essai, abonnements et paiement",
    content: (
      <>
        <p>
          Une période d&apos;essai gratuite de [14] jours est proposée. Les formules payantes, leurs
          limites et leurs prix sont décrits sur la page <Link href="/tarifs" className="text-primary underline-offset-4 hover:underline">Tarifs</Link>.
        </p>
        <ul>
          <li>Les abonnements sont prépayés par période (1, 3 ou 12 mois) et ne sont pas renouvelés automatiquement.</li>
          <li>Le paiement s&apos;effectue par Orange Money [ou tout autre moyen indiqué]. Une facture est émise après chaque paiement confirmé.</li>
          <li>Sauf disposition légale contraire, les sommes versées pour une période entamée ne sont pas remboursables : [à préciser].</li>
          <li>Lorsqu&apos;une limite est atteinte ou qu&apos;un abonnement expire, l&apos;espace passe en lecture seule pendant 30 jours avant toute suppression, après rappel.</li>
        </ul>
      </>
    ),
  },
  {
    id: "donnees",
    title: "Données de l'utilisateur",
    content: (
      <>
        <p>
          L&apos;organisation cliente reste propriétaire des données qu&apos;elle importe. Elle garantit
          disposer des droits et, le cas échéant, des bases légales nécessaires à leur traitement.
        </p>
        <p>
          L&apos;Éditeur traite ces données uniquement pour fournir le Service, en qualité de
          sous-traitant au sens du RGPD, conformément à l&apos;
          <Link href="/accord-traitement-donnees" className="text-primary underline-offset-4 hover:underline">
            accord de traitement des données
          </Link>
          . Les données personnelles des utilisateurs du Service sont traitées selon la{" "}
          <Link href="/confidentialite" className="text-primary underline-offset-4 hover:underline">
            politique de confidentialité
          </Link>
          .
        </p>
      </>
    ),
  },
  {
    id: "usage",
    title: "Usage acceptable",
    content: (
      <>
        <p>L&apos;utilisateur s&apos;interdit notamment :</p>
        <ul>
          <li>d&apos;importer des contenus illicites ou des données dont il n&apos;a pas le droit de disposer ;</li>
          <li>de tenter d&apos;accéder aux données d&apos;une autre organisation ou de contourner les mesures de sécurité ;</li>
          <li>de perturber le fonctionnement du Service (surcharge volontaire, extraction automatisée, rétro-ingénierie) ;</li>
          <li>de revendre ou de mettre le Service à disposition de tiers sans accord écrit de l&apos;Éditeur.</li>
        </ul>
      </>
    ),
  },
  {
    id: "disponibilite",
    title: "Disponibilité et évolutions",
    content: (
      <p>
        L&apos;Éditeur met en œuvre des moyens raisonnables pour assurer la disponibilité du Service,
        sans garantie d&apos;absence d&apos;interruption. Des opérations de maintenance peuvent être
        programmées ; l&apos;Éditeur s&apos;efforce de les annoncer à l&apos;avance. Le Service peut
        évoluer ; les fonctionnalités essentielles d&apos;une formule en cours ne sont pas retirées sans
        information préalable. [Niveau de service éventuel à préciser.]
      </p>
    ),
  },
  {
    id: "propriete",
    title: "Propriété intellectuelle",
    content: (
      <p>
        Le Service, ses logiciels, sa marque et ses contenus restent la propriété de l&apos;Éditeur.
        L&apos;organisation cliente dispose d&apos;un droit d&apos;utilisation personnel, non exclusif
        et non transférable, pour la durée de son abonnement. Les rapports, fichiers nettoyés et
        scripts exportés par l&apos;utilisateur lui appartiennent.
      </p>
    ),
  },
  {
    id: "responsabilite",
    title: "Responsabilité",
    content: (
      <p>
        La responsabilité de l&apos;Éditeur ne peut être engagée qu&apos;en cas de faute prouvée et
        est limitée aux dommages directs, dans la limite des sommes versées par le client au titre des
        [12] derniers mois. L&apos;Éditeur n&apos;est pas responsable des décisions prises sur la base
        des résultats produits par le Service. [Clause à adapter au droit applicable.]
      </p>
    ),
  },
  {
    id: "resiliation",
    title: "Durée, résiliation et suppression",
    content: (
      <p>
        L&apos;organisation peut cesser d&apos;utiliser le Service à tout moment, exporter ses données
        et demander la suppression complète de son organisation depuis ses réglages. L&apos;Éditeur
        peut suspendre un compte en cas de manquement grave aux présentes Conditions, après mise en
        demeure restée sans effet sauf urgence.
      </p>
    ),
  },
  {
    id: "droit",
    title: "Droit applicable et litiges",
    content: (
      <>
        <p>
          Les présentes Conditions sont régies par [droit applicable]. À défaut de résolution amiable,
          tout litige sera soumis aux juridictions compétentes de [ville / pays].
        </p>
        <p>
          Contact : <strong>[Adresse e-mail de contact]</strong> — [Adresse postale].
        </p>
      </>
    ),
  },
]

export default function TermsPage() {
  return (
    <LegalDocument
      title="Conditions d'utilisation"
      intro={
        <p>
          Ces conditions décrivent les règles d&apos;utilisation de YomiReport, les engagements de
          l&apos;éditeur et ceux des organisations clientes.
        </p>
      }
      sections={SECTIONS}
    />
  )
}
