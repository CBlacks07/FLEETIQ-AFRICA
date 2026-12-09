-- La photo du reçu papier, facultative, pour les paiements en espèces
ALTER TABLE paiement ADD COLUMN recu_papier uuid REFERENCES fichier;
