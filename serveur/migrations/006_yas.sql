-- TMoney s'appelle maintenant YAS
ALTER TABLE investisseur DROP CONSTRAINT investisseur_mode_reversement_check;
ALTER TABLE paiement DROP CONSTRAINT paiement_mode_check;
ALTER TABLE reversement DROP CONSTRAINT reversement_mode_check;
ALTER TABLE conducteur RENAME COLUMN tmoney TO yas;

-- Ces tables sont protégées contre les modifications, on ouvre juste le temps du changement de nom
ALTER TABLE paiement DISABLE TRIGGER paiement_fige;
ALTER TABLE reversement DISABLE TRIGGER reversement_fige;
ALTER TABLE journal DISABLE TRIGGER journal_fige;
UPDATE investisseur SET mode_reversement = 'yas' WHERE mode_reversement = 'tmoney';
UPDATE paiement SET mode = 'yas' WHERE mode = 'tmoney';
UPDATE reversement SET mode = 'yas' WHERE mode = 'tmoney';
UPDATE journal SET details = jsonb_set(details, '{mode}', '"yas"') WHERE details->>'mode' = 'tmoney';
UPDATE notification SET titre = replace(titre, 'TMoney', 'YAS'), message = replace(message, 'TMoney', 'YAS')
  WHERE titre LIKE '%TMoney%' OR message LIKE '%TMoney%';
ALTER TABLE paiement ENABLE TRIGGER paiement_fige;
ALTER TABLE reversement ENABLE TRIGGER reversement_fige;
ALTER TABLE journal ENABLE TRIGGER journal_fige;

ALTER TABLE investisseur ADD CONSTRAINT investisseur_mode_reversement_check CHECK (mode_reversement IN ('yas', 'flooz', 'banque'));
ALTER TABLE paiement ADD CONSTRAINT paiement_mode_check CHECK (mode IN ('yas', 'flooz', 'especes'));
ALTER TABLE reversement ADD CONSTRAINT reversement_mode_check CHECK (mode IN ('yas', 'flooz', 'banque'));
