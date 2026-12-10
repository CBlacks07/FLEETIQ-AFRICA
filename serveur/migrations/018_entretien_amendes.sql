-- Entretien des motos, et amendes ou frais d'incident que le conducteur doit rembourser

-- Vidange, pneus, freins, réparation… avec la date du prochain passage
CREATE TABLE moto_entretien (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  moto uuid NOT NULL REFERENCES moto,
  type text NOT NULL CHECK (type IN ('vidange', 'pneus', 'freins', 'revision', 'reparation', 'autre')),
  date date NOT NULL,
  kilometrage integer CHECK (kilometrage >= 0),
  -- Le garage ou le mécanicien
  prestataire text,
  description text,
  montant integer CHECK (montant > 0),
  -- Quand repasser au garage : sert aux alertes
  prochain date,
  fichier uuid REFERENCES fichier,
  auteur uuid NOT NULL REFERENCES utilisateur,
  cree_le timestamptz NOT NULL DEFAULT now(),
  CHECK (prochain IS NULL OR prochain >= date)
);
CREATE INDEX ON moto_entretien (moto, date DESC);

-- Le montant d'un incident peut être à la charge du conducteur, jusqu'à ce qu'il le rembourse
ALTER TABLE moto_incident
  ADD COLUMN a_rembourser boolean NOT NULL DEFAULT false,
  ADD COLUMN rembourse_le timestamptz,
  ADD COLUMN rembourse_par uuid REFERENCES utilisateur,
  ADD CONSTRAINT incident_rembourser CHECK (NOT a_rembourser OR (montant IS NOT NULL AND conducteur IS NOT NULL)),
  ADD CONSTRAINT incident_rembourse CHECK (rembourse_le IS NULL OR a_rembourser);
CREATE INDEX ON moto_incident (conducteur) WHERE conducteur IS NOT NULL;

GRANT SELECT, INSERT ON moto_entretien TO tricycles_app;
-- Seul le remboursement se modifie, le reste de l'incident ne bouge plus
GRANT UPDATE (rembourse_le, rembourse_par) ON moto_incident TO tricycles_app;
