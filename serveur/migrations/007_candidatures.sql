-- Les candidatures des conducteurs, de l'inscription au contrat signé
ALTER TABLE conducteur
  ADD COLUMN date_naissance date,
  ADD COLUMN lieu_naissance text,
  ADD COLUMN experience text CHECK (experience IN ('aucune', 'moins_1', '1_a_3', 'plus_3'));
ALTER TABLE contrat ADD COLUMN signe uuid REFERENCES fichier;

-- Un conducteur ajouté à la main par le gestionnaire n'a pas de candidature
CREATE TABLE candidature (
  conducteur uuid PRIMARY KEY REFERENCES conducteur,
  statut text NOT NULL DEFAULT 'brouillon'
    CHECK (statut IN ('brouillon', 'envoyee', 'en_examen', 'complement', 'acceptee', 'a_signer', 'active', 'refusee')),
  -- La moto réservée en attendant la signature
  moto uuid REFERENCES moto,
  consentement_le timestamptz NOT NULL DEFAULT now(),
  envoyee_le timestamptz,
  CHECK ((statut = 'a_signer') = (moto IS NOT NULL))
);
CREATE UNIQUE INDEX une_candidature_par_moto ON candidature (moto);

-- Chaque changement d'état, avec le message du gestionnaire
CREATE TABLE candidature_etape (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conducteur uuid NOT NULL REFERENCES candidature,
  statut text NOT NULL,
  message text,
  auteur uuid NOT NULL REFERENCES utilisateur,
  cree_le timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON candidature_etape (conducteur);
CREATE TRIGGER etape_figee BEFORE UPDATE OR DELETE ON candidature_etape FOR EACH ROW EXECUTE FUNCTION interdire();

-- Une pièce refaite remplace l'ancienne, qui reste dans la base
CREATE TABLE conducteur_piece (
  fichier uuid PRIMARY KEY REFERENCES fichier,
  conducteur uuid NOT NULL REFERENCES conducteur,
  type text NOT NULL CHECK (type IN ('visage', 'identite_recto', 'identite_verso', 'permis', 'garant')),
  remplacee_le timestamptz
);
CREATE UNIQUE INDEX une_piece_par_type ON conducteur_piece (conducteur, type) WHERE remplacee_le IS NULL;

-- Les codes envoyés avant que le compte existe
CREATE TABLE inscription_code (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  telephone text NOT NULL,
  code_hash text NOT NULL,
  cree_le timestamptz NOT NULL DEFAULT now(),
  expire_le timestamptz NOT NULL,
  essais integer NOT NULL DEFAULT 0,
  utilise boolean NOT NULL DEFAULT false
);
CREATE INDEX ON inscription_code (telephone, id DESC);

GRANT SELECT, INSERT ON candidature, candidature_etape, conducteur_piece, inscription_code TO tricycles_app;
GRANT UPDATE (statut, moto, envoyee_le) ON candidature TO tricycles_app;
GRANT UPDATE (remplacee_le) ON conducteur_piece TO tricycles_app;
GRANT UPDATE (essais, utilise) ON inscription_code TO tricycles_app;
GRANT DELETE ON inscription_code TO tricycles_app;
GRANT UPDATE (nom) ON utilisateur TO tricycles_app;
GRANT UPDATE (adresse, piece_identite, permis, yas, flooz, garant_nom, garant_telephone, date_naissance, lieu_naissance, experience)
  ON conducteur TO tricycles_app;
