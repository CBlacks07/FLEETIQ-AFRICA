-- Reprise des contrats commencés avant l'application (import Excel).
-- Ce qui a été payé et reversé avant est enregistré en un seul montant, avec le mode « reprise »

ALTER TABLE paiement DROP CONSTRAINT paiement_mode_check;
ALTER TABLE paiement ADD CONSTRAINT paiement_mode_check CHECK (mode IN ('yas', 'flooz', 'especes', 'reprise'));
-- Un paiement d'avant l'application n'a pas de référence d'opérateur
ALTER TABLE paiement DROP CONSTRAINT paiement_check1;
ALTER TABLE paiement ADD CONSTRAINT paiement_check1
  CHECK (mode IN ('especes', 'reprise') OR statut <> 'reussi' OR reference_operateur IS NOT NULL);

ALTER TABLE reversement DROP CONSTRAINT reversement_mode_check;
ALTER TABLE reversement ADD CONSTRAINT reversement_mode_check CHECK (mode IN ('yas', 'flooz', 'banque', 'reprise'));
-- La preuve reste obligatoire, sauf pour l'historique d'avant l'application
ALTER TABLE reversement ALTER COLUMN preuve DROP NOT NULL;
ALTER TABLE reversement ADD CONSTRAINT reversement_preuve_obligatoire CHECK (preuve IS NOT NULL OR mode = 'reprise');
