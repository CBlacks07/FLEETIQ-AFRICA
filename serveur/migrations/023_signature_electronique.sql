-- A12 : le conducteur signe son contrat sur son téléphone, en plus de l'exemplaire papier.
-- Signature tracée au doigt, confirmée par un code envoyé par SMS ; la preuve ne change plus jamais

CREATE TABLE code_signature (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  genere uuid NOT NULL REFERENCES contrat_genere,
  code_hash text NOT NULL,
  expire_le timestamptz NOT NULL,
  essais integer NOT NULL DEFAULT 0,
  utilise boolean NOT NULL DEFAULT false,
  cree_le timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON code_signature (genere, id DESC);
GRANT SELECT, INSERT ON code_signature TO tricycles_app;
GRANT UPDATE (essais, utilise) ON code_signature TO tricycles_app;

CREATE TABLE signature_contrat (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  genere uuid NOT NULL UNIQUE REFERENCES contrat_genere,
  conducteur uuid NOT NULL REFERENCES conducteur,
  -- Le trait de la signature, et le PDF du contrat avec la signature et la page de preuve
  image uuid NOT NULL REFERENCES fichier,
  document uuid NOT NULL REFERENCES fichier,
  -- Empreinte SHA-256 du texte du contrat tel qu'il a été lu et signé
  empreinte text NOT NULL,
  telephone text NOT NULL,
  ip text,
  appareil text,
  signe_le timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER signature_figee BEFORE UPDATE OR DELETE ON signature_contrat FOR EACH ROW EXECUTE FUNCTION interdire();
GRANT SELECT, INSERT ON signature_contrat TO tricycles_app;
