-- Effacement des données personnelles sur demande (loi togolaise sur les données personnelles).
-- La personne devient anonyme : nom, téléphone, pièces, adresses, comptes, appareils disparaissent.
-- Les écritures d'argent, les contrats et conventions signés et le journal restent : la comptabilité doit être gardée.

CREATE TABLE demande_effacement (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  utilisateur uuid NOT NULL REFERENCES utilisateur,
  motif text,
  statut text NOT NULL DEFAULT 'en_attente' CHECK (statut IN ('en_attente', 'faite', 'refusee')),
  reponse text,
  traite_le timestamptz,
  traite_par uuid REFERENCES utilisateur,
  cree_le timestamptz NOT NULL DEFAULT now(),
  CHECK (statut <> 'refusee' OR reponse IS NOT NULL)
);
CREATE UNIQUE INDEX une_demande_effacement ON demande_effacement (utilisateur) WHERE statut = 'en_attente';
GRANT SELECT, INSERT ON demande_effacement TO tricycles_app;
GRANT UPDATE (statut, reponse, traite_le, traite_par, motif) ON demande_effacement TO tricycles_app;

-- Le numéro qui remplace le nom et le téléphone d'une personne effacée
CREATE SEQUENCE numero_efface;

-- Une demande de modification traitée ne change plus, sauf pour en retirer les données d'une personne effacée
CREATE OR REPLACE FUNCTION demande_figee() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.statut <> 'en_attente' AND NOT (
    NEW.valeur = '[effacé]' AND NEW.ancienne IS NOT DISTINCT FROM CASE WHEN OLD.ancienne IS NULL THEN NULL ELSE '[effacé]' END
    AND NEW.motif IS NOT DISTINCT FROM CASE WHEN OLD.motif IS NULL THEN NULL ELSE '[effacé]' END
    AND NEW.statut = OLD.statut AND NEW.champ = OLD.champ AND NEW.utilisateur = OLD.utilisateur
    AND NEW.reponse IS NOT DISTINCT FROM OLD.reponse AND NEW.traite_le IS NOT DISTINCT FROM OLD.traite_le
    AND NEW.traite_par IS NOT DISTINCT FROM OLD.traite_par AND NEW.cree_le = OLD.cree_le
  ) THEN
    RAISE EXCEPTION 'Écriture protégée : demande déjà traitée';
  END IF;
  RETURN NEW;
END $$;

-- Fait tout l'effacement d'un coup. Renvoie les fichiers à retirer aussi du disque
CREATE FUNCTION effacer_personne(cible uuid) RETURNS uuid[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  fichiers uuid[];
  n bigint;
  ancien text;
BEGIN
  IF (SELECT role FROM utilisateur WHERE id = cible) NOT IN ('conducteur', 'investisseur') THEN
    RAISE EXCEPTION 'Seuls un conducteur ou un investisseur peuvent être effacés';
  END IF;
  SELECT coalesce(array_agg(fichier), '{}') INTO fichiers FROM (
    SELECT fichier FROM conducteur_piece WHERE conducteur = cible
    UNION SELECT fichier FROM investisseur_piece WHERE investisseur = cible AND type = 'identite') x;
  DELETE FROM conducteur_piece WHERE conducteur = cible;
  DELETE FROM investisseur_piece WHERE investisseur = cible AND type = 'identite';
  DELETE FROM fichier_contenu WHERE fichier = ANY(fichiers);
  DELETE FROM fichier WHERE id = ANY(fichiers);

  n := nextval('numero_efface');
  SELECT telephone INTO ancien FROM utilisateur WHERE id = cible;
  UPDATE utilisateur SET nom = 'Personne effacée n° ' || n, telephone = '+9990' || lpad(n::text, 10, '0'), email = NULL,
    mot_de_passe = NULL, actif = false, essais_rates = 0, verrouille_jusqu = NULL WHERE id = cible;
  UPDATE conducteur SET adresse = NULL, piece_identite = NULL, permis = NULL, yas = NULL, flooz = NULL, garant_nom = NULL,
    garant_telephone = NULL, garant_lien = NULL, garant_adresse = NULL, date_naissance = NULL, lieu_naissance = NULL,
    experience = NULL, piece_type = NULL, piece_expire = NULL, especes_autorisees = false, especes_motif = NULL WHERE id = cible;
  -- Le mode habituel doit garder un compte : on le remplace au lieu de le vider
  UPDATE investisseur SET piece_identite = NULL, adresse = NULL,
    compte_yas = CASE WHEN compte_yas IS NULL THEN NULL ELSE '[effacé]' END, compte_flooz = CASE WHEN compte_flooz IS NULL THEN NULL ELSE '[effacé]' END,
    banque = CASE WHEN banque IS NULL THEN NULL ELSE '[effacé]' END, compte_banque = CASE WHEN compte_banque IS NULL THEN NULL ELSE '[effacé]' END, titulaire = NULL, date_naissance = NULL, piece_type = NULL, piece_expire = NULL,
    proche_nom = NULL, proche_telephone = NULL, proche_lien = NULL WHERE id = cible;

  DELETE FROM session WHERE utilisateur = cible;
  DELETE FROM appareil WHERE utilisateur = cible;
  DELETE FROM code_sms WHERE utilisateur = cible;
  DELETE FROM inscription_code WHERE telephone = ancien;
  DELETE FROM notification WHERE utilisateur = cible;
  UPDATE demande_profil SET valeur = '[effacé]', ancienne = CASE WHEN ancienne IS NULL THEN NULL ELSE '[effacé]' END,
    motif = CASE WHEN motif IS NULL THEN NULL ELSE '[effacé]' END WHERE utilisateur = cible;
  UPDATE demande_effacement SET motif = NULL WHERE utilisateur = cible;
  RETURN fichiers;
END $$;
REVOKE ALL ON FUNCTION effacer_personne(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION effacer_personne(uuid) TO tricycles_app;
