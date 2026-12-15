-- R8 : au-delà de ce nombre de jours, une somme due à un investisseur et pas encore reversée est signalée au gestionnaire
ALTER TABLE parametres ADD COLUMN delai_reversement integer NOT NULL DEFAULT 7 CHECK (delai_reversement BETWEEN 1 AND 90);
GRANT UPDATE (delai_reversement) ON parametres TO tricycles_app;
