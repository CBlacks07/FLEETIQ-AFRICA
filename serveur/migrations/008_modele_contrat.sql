-- Le texte du contrat, que le gestionnaire peut changer. Chaque version est gardée telle quelle
CREATE TABLE modele_contrat (
  version integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  texte text NOT NULL,
  auteur uuid REFERENCES utilisateur,
  cree_le timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER modele_fige BEFORE UPDATE OR DELETE ON modele_contrat FOR EACH ROW EXECUTE FUNCTION interdire();

-- Chaque contrat sorti en PDF, avec son numéro et les valeurs du moment
CREATE TABLE contrat_genere (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero integer GENERATED ALWAYS AS IDENTITY UNIQUE,
  conducteur uuid NOT NULL REFERENCES conducteur,
  moto uuid NOT NULL REFERENCES moto,
  modele integer NOT NULL REFERENCES modele_contrat,
  debut timestamptz NOT NULL,
  premiere_echeance date NOT NULL,
  valeurs jsonb NOT NULL,
  auteur uuid NOT NULL REFERENCES utilisateur,
  cree_le timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON contrat_genere (conducteur);
CREATE INDEX ON contrat_genere (moto);
CREATE TRIGGER genere_fige BEFORE UPDATE OR DELETE ON contrat_genere FOR EACH ROW EXECUTE FUNCTION interdire();

-- Le contrat retient le PDF qu'on a fait signer
ALTER TABLE contrat ADD COLUMN genere uuid UNIQUE REFERENCES contrat_genere;

GRANT SELECT, INSERT ON modele_contrat, contrat_genere TO tricycles_app;

-- Le modèle de départ, à faire relire par un juriste
INSERT INTO modele_contrat (texte) VALUES ($modele$# Contrat de travail-vente d'un tricycle

Entre les soussignés :

{gestionnaire}, gestionnaire de la flotte Fleetiq Africa, ci-après « le gestionnaire »,

et {conducteur}, né(e) le {conducteur_naissance} à {conducteur_lieu_naissance}, demeurant à {conducteur_adresse}, titulaire de la pièce d'identité n° {conducteur_piece} et du permis de conduire n° {conducteur_permis}, téléphone {conducteur_telephone}, ci-après « le conducteur »,

avec la garantie de {garant}, téléphone {garant_telephone}, ci-après « le garant ».

Il a été convenu ce qui suit.

## Article 1. Objet

Le gestionnaire confie au conducteur le tricycle {moto}, immatriculé {plaque}, numéro de châssis {chassis}. Le conducteur l'exploite et le rembourse chaque semaine. Quand il a tout payé, le tricycle devient sa propriété.

## Article 2. Prix et paiements

Le contrat commence le {date_debut}. Le conducteur paie au total {montant_total} ({montant_total_lettres} francs CFA), à raison de {montant_hebdo} ({montant_hebdo_lettres} francs CFA) par semaine, pendant {semaines} semaines.

Chaque paiement est dû le samedi avant 17h. La première échéance tombe le {premiere_echeance} et la dernière le {derniere_echeance}.

Le conducteur paie par YAS ou Flooz depuis l'application Fleetiq Africa. Les espèces ne sont acceptées qu'avec l'accord du gestionnaire, contre un reçu.

Le conducteur peut verser plus que la somme due : cette avance couvre les semaines suivantes.

## Article 3. Retards

Le conducteur a jusqu'au {tolerance} pour payer sans pénalité.

Passé ce délai, chaque échéance impayée entraîne une pénalité de {penalite}. Les pénalités s'ajoutent au prix et ne prolongent pas le contrat.

En cas de retard, le gestionnaire peut couper le moteur à distance grâce au GPS, jusqu'au paiement du retard et des pénalités. Les semaines de coupure ne prolongent pas le contrat.

## Article 4. Obligations du conducteur

- Utiliser le tricycle avec soin et respecter le code de la route.
- Payer l'entretien, les pannes et les réparations, y compris après un accident.
- Ne pas vendre, louer, prêter ni mettre en gage le tricycle avant la fin du contrat.
- Ne pas retirer ni débrancher le GPS.
- Prévenir le gestionnaire sans attendre en cas d'accident, de vol ou de saisie.

## Article 5. Engagement du garant

Le garant se porte caution du conducteur. Si le conducteur ne paie pas, le garant s'engage à régler les sommes dues ou à aider le gestionnaire à récupérer le tricycle.

## Article 6. Fin du contrat

Le contrat prend fin quand le conducteur a payé le prix total et toutes ses pénalités. Le gestionnaire lui remet alors le tricycle et les documents nécessaires au changement de propriétaire.

En cas d'abandon ou de faute grave, le gestionnaire peut mettre fin au contrat et confier le tricycle à un autre conducteur. Les sommes versées ne sont pas rendues, sauf l'avance qui n'a couvert aucune semaine. Le retard et les pénalités restent dus.

## Article 7. Litiges

En cas de désaccord, les parties cherchent d'abord une solution à l'amiable. À défaut, le tribunal de Lomé est compétent.

Fait à Lomé, le {date_contrat}, en deux exemplaires originaux.$modele$);
