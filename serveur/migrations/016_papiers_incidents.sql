-- Historique de chaque moto : ses papiers et ce qui lui est arrivé.
-- Rien ne s'efface ni ne se modifie : un papier renouvelé s'ajoute, l'ancien reste dans l'historique

-- Assurance, carte grise, visite technique, vignette, autre pièce
CREATE TABLE moto_papier (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  moto uuid NOT NULL REFERENCES moto,
  type text NOT NULL CHECK (type IN ('assurance', 'carte_grise', 'visite_technique', 'vignette', 'autre')),
  -- Le nom de la pièce, pour « autre »
  libelle text,
  numero text,
  -- L'assureur, la préfecture, le centre de visite…
  organisme text,
  debut date,
  fin date,
  -- Prime d'assurance, prix de la vignette…
  montant integer CHECK (montant > 0),
  fichier uuid REFERENCES fichier,
  note text,
  auteur uuid NOT NULL REFERENCES utilisateur,
  cree_le timestamptz NOT NULL DEFAULT now(),
  CHECK (fin IS NULL OR debut IS NULL OR fin >= debut),
  CHECK (type <> 'autre' OR libelle IS NOT NULL)
);
CREATE INDEX ON moto_papier (moto, cree_le DESC);

-- Accidents, infractions, vols, pannes. Le conducteur est celui qui avait la moto ce jour-là
CREATE TABLE moto_incident (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  moto uuid NOT NULL REFERENCES moto,
  type text NOT NULL CHECK (type IN ('accident', 'infraction', 'vol', 'panne', 'autre')),
  date date NOT NULL,
  conducteur uuid REFERENCES conducteur,
  lieu text,
  description text NOT NULL,
  -- Amende, réparation, franchise…
  montant integer CHECK (montant > 0),
  fichier uuid REFERENCES fichier,
  auteur uuid NOT NULL REFERENCES utilisateur,
  cree_le timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON moto_incident (moto, date DESC);

GRANT SELECT, INSERT ON moto_papier, moto_incident TO tricycles_app;
