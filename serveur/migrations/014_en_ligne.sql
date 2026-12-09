-- Pour le site en ligne : plusieurs copies du serveur tournent en même temps,
-- ce qui était gardé en mémoire ou sur le disque passe dans la base

-- Le dernier SMS simulé de chaque numéro, affiché pendant les essais
CREATE TABLE sms_essai (
  telephone text PRIMARY KEY,
  message text NOT NULL,
  le timestamptz NOT NULL DEFAULT now()
);

-- Le contenu des fichiers quand il n'y a pas de disque
CREATE TABLE fichier_contenu (
  fichier uuid PRIMARY KEY REFERENCES fichier,
  contenu bytea NOT NULL
);

-- Dernier passage de chaque tâche planifiée, pour rattraper celles qui ont été manquées
CREATE TABLE tache_passage (
  nom text PRIMARY KEY,
  le timestamptz NOT NULL
);

GRANT SELECT, INSERT, UPDATE, DELETE ON sms_essai TO tricycles_app;
GRANT SELECT, INSERT ON fichier_contenu TO tricycles_app;
GRANT SELECT, INSERT, UPDATE ON tache_passage TO tricycles_app;
