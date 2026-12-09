-- L'investisseur a aussi une adresse
ALTER TABLE investisseur ADD COLUMN adresse text;

-- Un investisseur ou un conducteur demande à changer son nom, son téléphone ou son adresse.
-- Le gestionnaire accepte (le changement est fait) ou refuse, avec un mot d'explication.
CREATE TABLE demande_profil (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  utilisateur uuid NOT NULL REFERENCES utilisateur,
  champ text NOT NULL CHECK (champ IN ('nom', 'telephone', 'adresse')),
  ancienne text,
  valeur text NOT NULL,
  motif text,
  statut text NOT NULL DEFAULT 'en_attente' CHECK (statut IN ('en_attente', 'acceptee', 'refusee', 'annulee')),
  reponse text,
  traite_le timestamptz,
  traite_par uuid REFERENCES utilisateur,
  cree_le timestamptz NOT NULL DEFAULT now(),
  CHECK (statut <> 'refusee' OR reponse IS NOT NULL)
);
CREATE INDEX ON demande_profil (utilisateur, cree_le DESC);
-- Une seule demande en attente par champ
CREATE UNIQUE INDEX une_demande_par_champ ON demande_profil (utilisateur, champ) WHERE statut = 'en_attente';

-- Une demande traitée ne change plus
CREATE FUNCTION demande_figee() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.statut <> 'en_attente' THEN
    RAISE EXCEPTION 'Écriture protégée : demande déjà traitée';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION demande_figee() FROM PUBLIC;
CREATE TRIGGER demande_traitee BEFORE UPDATE ON demande_profil FOR EACH ROW EXECUTE FUNCTION demande_figee();
CREATE TRIGGER demande_suppression BEFORE DELETE ON demande_profil FOR EACH ROW EXECUTE FUNCTION interdire();

GRANT SELECT, INSERT ON demande_profil TO tricycles_app;
GRANT UPDATE (statut, reponse, traite_le, traite_par) ON demande_profil TO tricycles_app;
GRANT UPDATE (telephone) ON utilisateur TO tricycles_app;
GRANT UPDATE (adresse) ON investisseur TO tricycles_app;
