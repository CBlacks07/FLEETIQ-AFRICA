-- L'application n'est plus propriétaire des tables.
-- Elle lit et ajoute, et ne modifie que les colonnes dont elle a besoin.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO tricycles_app;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM tricycles_app;
REVOKE ALL ON FUNCTION interdire() FROM PUBLIC;

GRANT SELECT, INSERT ON utilisateur, session, code_sms, investisseur, conducteur, moto, contrat, paiement,
  penalite_annulee, fichier, reversement, evenement_moto, notification, journal TO tricycles_app;
GRANT SELECT ON parametres TO tricycles_app;

GRANT UPDATE (mot_de_passe, actif, essais_rates, verrouille_jusqu) ON utilisateur TO tricycles_app;
GRANT UPDATE (vu_le) ON session TO tricycles_app;
GRANT UPDATE (essais, utilise) ON code_sms TO tricycles_app;
GRANT UPDATE (especes_autorisees, especes_motif) ON conducteur TO tricycles_app;
GRANT UPDATE (statut, arrete_le, motif_fin, surplus_rendu, dette_abandonnee) ON contrat TO tricycles_app;
GRANT UPDATE (statut, date, reference_operateur, frais, remis_le, annule_le, motif_annulation) ON paiement TO tricycles_app;
GRANT UPDATE (statut, message, reponse, motif_annulation) ON reversement TO tricycles_app;
GRANT UPDATE (sms_envoye_le, sms_essais, lu_le) ON notification TO tricycles_app;
GRANT UPDATE (montant_total, montant_hebdo, taux_commission, penalite) ON parametres TO tricycles_app;
-- Il faut un droit de modification pour pouvoir verrouiller une ligne
GRANT UPDATE (gps_id) ON moto TO tricycles_app;
GRANT UPDATE (frequence) ON investisseur TO tricycles_app;

-- Les seules lignes qu'elle peut effacer
GRANT DELETE ON session, code_sms TO tricycles_app;
