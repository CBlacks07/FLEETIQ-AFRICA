-- Montants en FCFA. On ne stocke aucun total, tout est recalculé

CREATE TABLE utilisateur (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nom text NOT NULL,
  telephone text NOT NULL UNIQUE CHECK (telephone ~ '^\+[0-9]{8,15}$'),
  email text,
  role text NOT NULL CHECK (role IN ('gestionnaire', 'agent', 'investisseur', 'conducteur')),
  mot_de_passe text,
  actif boolean NOT NULL DEFAULT true,
  essais_rates integer NOT NULL DEFAULT 0,
  verrouille_jusqu timestamptz,
  cree_le timestamptz NOT NULL DEFAULT now()
);
-- Un seul gestionnaire
CREATE UNIQUE INDEX un_seul_gestionnaire ON utilisateur (role) WHERE role = 'gestionnaire';

CREATE TABLE session (
  jeton_hash text PRIMARY KEY,
  utilisateur uuid NOT NULL REFERENCES utilisateur ON DELETE CASCADE,
  vu_le timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON session (utilisateur);

CREATE TABLE code_sms (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  utilisateur uuid NOT NULL REFERENCES utilisateur ON DELETE CASCADE,
  code_hash text NOT NULL,
  cree_le timestamptz NOT NULL DEFAULT now(),
  expire_le timestamptz NOT NULL,
  essais integer NOT NULL DEFAULT 0,
  utilise boolean NOT NULL DEFAULT false
);
CREATE INDEX ON code_sms (utilisateur, cree_le DESC);

CREATE TABLE investisseur (
  id uuid PRIMARY KEY REFERENCES utilisateur,
  mode_reversement text NOT NULL CHECK (mode_reversement IN ('tmoney', 'flooz', 'banque')),
  compte_reversement text NOT NULL,
  frequence text NOT NULL DEFAULT 'semaine' CHECK (frequence IN ('semaine', 'mois', 'demande')),
  piece_identite text
);

CREATE TABLE conducteur (
  id uuid PRIMARY KEY REFERENCES utilisateur,
  adresse text,
  piece_identite text,
  permis text,
  tmoney text,
  flooz text,
  garant_nom text,
  garant_telephone text,
  especes_autorisees boolean NOT NULL DEFAULT false,
  especes_motif text,
  CHECK (NOT especes_autorisees OR especes_motif IS NOT NULL)
);

CREATE TABLE moto (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plaque text NOT NULL UNIQUE,
  chassis text NOT NULL UNIQUE,
  marque text NOT NULL,
  modele text NOT NULL,
  date_achat date NOT NULL,
  prix_achat integer NOT NULL CHECK (prix_achat > 0),
  investisseur uuid NOT NULL REFERENCES investisseur,
  gps_id text,
  cree_le timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON moto (investisseur);

CREATE TABLE contrat (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  moto uuid NOT NULL REFERENCES moto,
  conducteur uuid NOT NULL REFERENCES conducteur,
  debut timestamptz NOT NULL,
  premiere_echeance date NOT NULL CHECK (extract(isodow FROM premiere_echeance) = 6),
  montant_total integer NOT NULL CHECK (montant_total > 0),
  montant_hebdo integer NOT NULL CHECK (montant_hebdo > 0),
  taux_commission integer NOT NULL CHECK (taux_commission BETWEEN 0 AND 10000),
  penalite integer NOT NULL CHECK (penalite >= 0),
  penalites_depuis timestamptz,
  statut text NOT NULL DEFAULT 'actif' CHECK (statut IN ('actif', 'suspendu', 'remplace', 'solde', 'resilie')),
  arrete_le timestamptz,
  motif_fin text,
  contrat_precedent uuid UNIQUE REFERENCES contrat,
  surplus_rendu integer NOT NULL DEFAULT 0 CHECK (surplus_rendu >= 0),
  dette_abandonnee boolean NOT NULL DEFAULT false,
  cree_le timestamptz NOT NULL DEFAULT now(),
  CHECK ((statut IN ('remplace', 'resilie')) = (arrete_le IS NOT NULL)),
  CHECK (arrete_le IS NULL OR motif_fin IS NOT NULL)
);
CREATE INDEX ON contrat (moto);
CREATE UNIQUE INDEX un_contrat_en_cours_par_moto ON contrat (moto) WHERE statut IN ('actif', 'suspendu');
CREATE UNIQUE INDEX un_contrat_en_cours_par_conducteur ON contrat (conducteur) WHERE statut IN ('actif', 'suspendu');

CREATE TABLE paiement (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contrat uuid NOT NULL REFERENCES contrat,
  montant integer NOT NULL CHECK (montant > 0),
  mode text NOT NULL CHECK (mode IN ('tmoney', 'flooz', 'especes')),
  statut text NOT NULL CHECK (statut IN ('en_attente', 'reussi', 'echoue')),
  lance_le timestamptz NOT NULL,
  -- Vide tant que le paiement n'est pas confirmé
  date timestamptz,
  numero text,
  reference_operateur text,
  frais integer NOT NULL DEFAULT 0 CHECK (frais >= 0),
  saisi_par uuid NOT NULL REFERENCES utilisateur,
  remis_le timestamptz,
  annule_le timestamptz,
  motif_annulation text,
  cree_le timestamptz NOT NULL DEFAULT now(),
  CHECK ((statut = 'reussi') = (date IS NOT NULL)),
  CHECK (mode = 'especes' OR statut <> 'reussi' OR reference_operateur IS NOT NULL),
  CHECK (annule_le IS NULL OR (statut = 'reussi' AND motif_annulation IS NOT NULL))
);
CREATE INDEX ON paiement (contrat);
CREATE INDEX ON paiement (lance_le) WHERE statut = 'en_attente';
CREATE INDEX ON paiement (saisi_par) WHERE mode = 'especes' AND remis_le IS NULL;
CREATE UNIQUE INDEX reference_operateur_unique ON paiement (mode, reference_operateur);

CREATE TABLE penalite_annulee (
  contrat uuid NOT NULL REFERENCES contrat,
  echeance integer NOT NULL CHECK (echeance > 0),
  motif text NOT NULL,
  auteur uuid NOT NULL REFERENCES utilisateur,
  cree_le timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (contrat, echeance)
);

CREATE TABLE fichier (
  id uuid PRIMARY KEY,
  nom text NOT NULL,
  type text NOT NULL CHECK (type IN ('image/jpeg', 'image/png', 'application/pdf')),
  taille integer NOT NULL,
  cree_le timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reversement (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  investisseur uuid NOT NULL REFERENCES investisseur,
  date timestamptz NOT NULL,
  montant integer NOT NULL CHECK (montant > 0),
  mode text NOT NULL CHECK (mode IN ('tmoney', 'flooz', 'banque')),
  reference text NOT NULL CHECK (reference <> ''),
  preuve uuid NOT NULL REFERENCES fichier,
  statut text NOT NULL DEFAULT 'confirme' CHECK (statut IN ('confirme', 'recu', 'signale', 'annule')),
  message text,
  reponse text,
  motif_annulation text,
  saisi_par uuid NOT NULL REFERENCES utilisateur,
  cree_le timestamptz NOT NULL DEFAULT now(),
  CHECK (statut <> 'annule' OR motif_annulation IS NOT NULL)
);
CREATE INDEX ON reversement (investisseur);
CREATE UNIQUE INDEX reference_reversement_unique ON reversement (mode, reference) WHERE statut <> 'annule';

CREATE TABLE evenement_moto (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  moto uuid NOT NULL REFERENCES moto,
  type text NOT NULL CHECK (type IN ('coupure', 'remise_en_marche', 'incident', 'relance', 'changement_conducteur')),
  note text,
  auteur uuid NOT NULL REFERENCES utilisateur,
  date timestamptz NOT NULL
);
CREATE INDEX ON evenement_moto (moto, date DESC);

CREATE TABLE notification (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  utilisateur uuid NOT NULL REFERENCES utilisateur,
  titre text NOT NULL,
  message text NOT NULL,
  -- Évite d'envoyer deux fois le même rappel
  cle text UNIQUE,
  sms boolean NOT NULL DEFAULT false,
  sms_envoye_le timestamptz,
  sms_essais integer NOT NULL DEFAULT 0,
  lu_le timestamptz,
  cree_le timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON notification (utilisateur, id DESC);
CREATE INDEX ON notification (id) WHERE sms AND sms_envoye_le IS NULL;

CREATE TABLE journal (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cree_le timestamptz NOT NULL DEFAULT now(),
  auteur uuid REFERENCES utilisateur,
  action text NOT NULL,
  moto uuid REFERENCES moto,
  investisseur uuid REFERENCES investisseur,
  conducteur uuid REFERENCES conducteur,
  details jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX ON journal (moto);
CREATE INDEX ON journal (investisseur);
CREATE INDEX ON journal (conducteur);

CREATE TABLE parametres (
  unique_ligne boolean PRIMARY KEY DEFAULT true CHECK (unique_ligne),
  montant_total integer NOT NULL DEFAULT 2500000 CHECK (montant_total > 0),
  montant_hebdo integer NOT NULL DEFAULT 25000 CHECK (montant_hebdo > 0),
  taux_commission integer NOT NULL DEFAULT 1000 CHECK (taux_commission BETWEEN 0 AND 10000),
  penalite integer NOT NULL DEFAULT 1000 CHECK (penalite >= 0)
);
INSERT INTO parametres DEFAULT VALUES;

-- On ne supprime jamais un paiement et on ne change pas son montant
CREATE FUNCTION interdire() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Écriture protégée : % interdit sur %', TG_OP, TG_TABLE_NAME;
END $$;

CREATE TRIGGER journal_fige BEFORE UPDATE OR DELETE ON journal FOR EACH ROW EXECUTE FUNCTION interdire();
CREATE TRIGGER journal_vidage BEFORE TRUNCATE ON journal EXECUTE FUNCTION interdire();
CREATE TRIGGER penalite_figee BEFORE UPDATE OR DELETE ON penalite_annulee FOR EACH ROW EXECUTE FUNCTION interdire();
CREATE TRIGGER contrat_suppression BEFORE DELETE ON contrat FOR EACH ROW EXECUTE FUNCTION interdire();
CREATE TRIGGER paiement_suppression BEFORE DELETE ON paiement FOR EACH ROW EXECUTE FUNCTION interdire();
CREATE TRIGGER reversement_suppression BEFORE DELETE ON reversement FOR EACH ROW EXECUTE FUNCTION interdire();

CREATE TRIGGER paiement_fige BEFORE UPDATE ON paiement FOR EACH ROW
  WHEN (
    (OLD.contrat, OLD.montant, OLD.mode) IS DISTINCT FROM (NEW.contrat, NEW.montant, NEW.mode)
    OR (OLD.statut = 'reussi' AND (OLD.statut, OLD.date, OLD.reference_operateur)
        IS DISTINCT FROM (NEW.statut, NEW.date, NEW.reference_operateur))
    OR (OLD.annule_le IS NOT NULL AND NEW.annule_le IS DISTINCT FROM OLD.annule_le)
  ) EXECUTE FUNCTION interdire();

CREATE TRIGGER reversement_fige BEFORE UPDATE ON reversement FOR EACH ROW
  WHEN (
    (OLD.investisseur, OLD.date, OLD.montant, OLD.mode, OLD.reference, OLD.preuve)
      IS DISTINCT FROM (NEW.investisseur, NEW.date, NEW.montant, NEW.mode, NEW.reference, NEW.preuve)
    OR OLD.statut = 'annule'
  ) EXECUTE FUNCTION interdire();

CREATE TRIGGER contrat_fige BEFORE UPDATE ON contrat FOR EACH ROW
  WHEN (
    (OLD.moto, OLD.conducteur, OLD.debut, OLD.premiere_echeance, OLD.montant_total, OLD.montant_hebdo, OLD.taux_commission, OLD.penalite)
      IS DISTINCT FROM
    (NEW.moto, NEW.conducteur, NEW.debut, NEW.premiere_echeance, NEW.montant_total, NEW.montant_hebdo, NEW.taux_commission, NEW.penalite)
  ) EXECUTE FUNCTION interdire();
