-- Les photos d'une moto. On les retire de l'affichage sans les effacer
CREATE TABLE moto_photo (
  fichier uuid PRIMARY KEY REFERENCES fichier,
  moto uuid NOT NULL REFERENCES moto,
  ordre bigint GENERATED ALWAYS AS IDENTITY,
  retiree_le timestamptz
);
CREATE INDEX ON moto_photo (moto);
GRANT SELECT, INSERT, UPDATE (retiree_le) ON moto_photo TO tricycles_app;
