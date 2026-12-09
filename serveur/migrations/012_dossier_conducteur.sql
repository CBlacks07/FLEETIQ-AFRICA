-- Dossier du candidat plus sérieux : pièce avec sa date de fin, garant mieux connu, déclaration datée
ALTER TABLE conducteur
  ADD COLUMN piece_type text CHECK (piece_type IN ('cni', 'passeport', 'electeur', 'sejour')),
  ADD COLUMN piece_expire date,
  ADD COLUMN garant_lien text,
  ADD COLUMN garant_adresse text;

-- Le moment où le candidat a certifié ses informations et l'accord de son garant
ALTER TABLE candidature ADD COLUMN declaration_le timestamptz;

GRANT UPDATE (piece_type, piece_expire, garant_lien, garant_adresse) ON conducteur TO tricycles_app;
GRANT UPDATE (declaration_le) ON candidature TO tricycles_app;
