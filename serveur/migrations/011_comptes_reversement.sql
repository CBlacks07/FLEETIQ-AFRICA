-- Fiche investisseur plus sûre : identité vérifiée, plusieurs comptes, une personne à prévenir

-- Un compte par mode (YAS, Flooz, banque) et son mode habituel
ALTER TABLE investisseur
  ADD COLUMN compte_yas text,
  ADD COLUMN compte_flooz text,
  ADD COLUMN banque text,
  ADD COLUMN compte_banque text,
  -- Rempli seulement si les comptes ne sont pas à son nom
  ADD COLUMN titulaire text,
  ADD COLUMN comptes_modifies_le timestamptz,
  ADD COLUMN date_naissance date,
  ADD COLUMN piece_type text CHECK (piece_type IN ('cni', 'passeport', 'electeur', 'sejour')),
  ADD COLUMN piece_expire date,
  ADD COLUMN proche_nom text,
  ADD COLUMN proche_telephone text,
  ADD COLUMN proche_lien text;

UPDATE investisseur SET compte_yas = compte_reversement WHERE mode_reversement = 'yas';
UPDATE investisseur SET compte_flooz = compte_reversement WHERE mode_reversement = 'flooz';
UPDATE investisseur SET compte_banque = compte_reversement, banque = 'Banque' WHERE mode_reversement = 'banque';
ALTER TABLE investisseur DROP COLUMN compte_reversement;

-- Le mode habituel doit avoir son compte
ALTER TABLE investisseur ADD CONSTRAINT compte_du_mode_habituel CHECK (CASE mode_reversement
  WHEN 'yas' THEN compte_yas IS NOT NULL
  WHEN 'flooz' THEN compte_flooz IS NOT NULL
  ELSE compte_banque IS NOT NULL AND banque IS NOT NULL END);

-- La pièce d'identité et la convention signée. Une pièce refaite remplace l'ancienne, qui reste
CREATE TABLE investisseur_piece (
  fichier uuid PRIMARY KEY REFERENCES fichier,
  investisseur uuid NOT NULL REFERENCES investisseur,
  type text NOT NULL CHECK (type IN ('identite', 'convention')),
  remplacee_le timestamptz
);
CREATE UNIQUE INDEX une_piece_investisseur_par_type ON investisseur_piece (investisseur, type) WHERE remplacee_le IS NULL;

GRANT SELECT, INSERT ON investisseur_piece TO tricycles_app;
GRANT UPDATE (remplacee_le) ON investisseur_piece TO tricycles_app;
GRANT UPDATE (mode_reversement, compte_yas, compte_flooz, banque, compte_banque, titulaire, comptes_modifies_le,
  date_naissance, piece_type, piece_identite, piece_expire, proche_nom, proche_telephone, proche_lien) ON investisseur TO tricycles_app;
