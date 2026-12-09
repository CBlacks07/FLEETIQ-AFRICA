-- Appareils de confiance : après un premier code SMS, on rouvre la session avec l'empreinte ou un code personnel
CREATE TABLE appareil (
  id uuid PRIMARY KEY,
  utilisateur uuid NOT NULL REFERENCES utilisateur ON DELETE CASCADE,
  -- Par exemple « Android, Chrome »
  nom text NOT NULL,
  -- Le secret gardé dans un cookie du téléphone, seulement son empreinte ici
  cle_hash text NOT NULL UNIQUE,
  -- Le code de 4 à 6 chiffres, chiffré comme un mot de passe
  code_hash text,
  -- La clé publique de l'empreinte (WebAuthn). L'empreinte elle-même ne quitte jamais le téléphone
  empreinte_id text UNIQUE,
  empreinte_cle text,
  empreinte_alg integer,
  empreinte_compteur bigint NOT NULL DEFAULT 0,
  -- Le défi à signer, valable quelques minutes
  defi text,
  defi_expire timestamptz,
  essais integer NOT NULL DEFAULT 0,
  cree_le timestamptz NOT NULL DEFAULT now(),
  utilise_le timestamptz NOT NULL DEFAULT now(),
  retire_le timestamptz
);
CREATE INDEX ON appareil (utilisateur);

-- La session sait de quel appareil elle vient
ALTER TABLE session ADD COLUMN appareil uuid REFERENCES appareil;
CREATE INDEX ON session (appareil);

GRANT SELECT, INSERT ON appareil TO tricycles_app;
GRANT UPDATE (code_hash, empreinte_id, empreinte_cle, empreinte_alg, empreinte_compteur, defi, defi_expire, essais, utilise_le, retire_le)
  ON appareil TO tricycles_app;
