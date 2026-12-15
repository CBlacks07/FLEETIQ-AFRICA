-- Quand un contrat est soldé, on propose à l'investisseur de financer une nouvelle moto (10.5)
CREATE TABLE reinvestissement (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contrat uuid NOT NULL UNIQUE REFERENCES contrat,
  investisseur uuid NOT NULL REFERENCES utilisateur,
  moto uuid NOT NULL REFERENCES moto,
  -- a_proposer : en attente du gestionnaire ; propose : SMS envoyé ; interesse / pas_maintenant : réponse de l'investisseur ;
  -- nouvelle_moto : la moto est achetée ; ecarte : le gestionnaire a laissé tomber
  statut text NOT NULL DEFAULT 'a_proposer' CHECK (statut IN ('a_proposer', 'propose', 'interesse', 'pas_maintenant', 'nouvelle_moto', 'ecarte')),
  propose_le timestamptz,
  reponse_le timestamptz,
  nouvelle_moto uuid REFERENCES moto,
  cree_le timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON reinvestissement (investisseur);
GRANT SELECT, INSERT, DELETE ON reinvestissement TO tricycles_app;
GRANT UPDATE (statut, propose_le, reponse_le, nouvelle_moto) ON reinvestissement TO tricycles_app;
