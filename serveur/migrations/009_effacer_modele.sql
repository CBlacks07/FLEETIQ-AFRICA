-- Une version du modèle peut être effacée si aucun contrat n'en est sorti
-- (la clé étrangère de contrat_genere l'empêche sinon) et s'il en reste une autre.
DROP TRIGGER modele_fige ON modele_contrat;
CREATE TRIGGER modele_fige BEFORE UPDATE ON modele_contrat FOR EACH ROW EXECUTE FUNCTION interdire();

CREATE FUNCTION garder_un_modele() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM modele_contrat WHERE version <> OLD.version) THEN
    RAISE EXCEPTION 'Il faut garder au moins une version du modèle de contrat';
  END IF;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION garder_un_modele() FROM PUBLIC;
CREATE TRIGGER modele_dernier BEFORE DELETE ON modele_contrat FOR EACH ROW EXECUTE FUNCTION garder_un_modele();

GRANT DELETE ON modele_contrat TO tricycles_app;
