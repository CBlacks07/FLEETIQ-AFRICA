-- Textes des SMS réécrits par le gestionnaire. Une ligne absente : le texte de départ, écrit dans messages.ts
CREATE TABLE modele_message (
  cle text PRIMARY KEY,
  texte text NOT NULL CHECK (length(texte) BETWEEN 10 AND 480),
  modifie_par uuid NOT NULL REFERENCES utilisateur,
  modifie_le timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON modele_message TO tricycles_app;
