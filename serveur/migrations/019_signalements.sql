-- Un conducteur signale un problème sur sa moto depuis son téléphone (panne, accident…).
-- Le gestionnaire le valide, ce qui l'ajoute aux incidents de la moto, ou le rejette avec un motif
CREATE TABLE signalement (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  moto uuid NOT NULL REFERENCES moto,
  conducteur uuid NOT NULL REFERENCES conducteur,
  type text NOT NULL CHECK (type IN ('panne', 'accident', 'vol', 'infraction', 'autre')),
  date date NOT NULL,
  lieu text,
  description text NOT NULL,
  fichier uuid REFERENCES fichier,
  cree_le timestamptz NOT NULL DEFAULT now(),
  statut text NOT NULL DEFAULT 'en_attente' CHECK (statut IN ('en_attente', 'valide', 'rejete')),
  traite_le timestamptz,
  traite_par uuid REFERENCES utilisateur,
  motif text,
  -- L'incident créé quand le signalement est validé
  incident uuid REFERENCES moto_incident,
  CHECK ((statut = 'en_attente') = (traite_le IS NULL)),
  CHECK (statut <> 'valide' OR incident IS NOT NULL),
  CHECK (statut <> 'rejete' OR motif IS NOT NULL)
);
CREATE INDEX ON signalement (moto, cree_le DESC);
CREATE INDEX ON signalement (conducteur, cree_le DESC);
CREATE INDEX ON signalement (statut) WHERE statut = 'en_attente';

GRANT SELECT, INSERT ON signalement TO tricycles_app;
-- Seule la décision du gestionnaire se note après coup
GRANT UPDATE (statut, traite_le, traite_par, motif, incident) ON signalement TO tricycles_app;
