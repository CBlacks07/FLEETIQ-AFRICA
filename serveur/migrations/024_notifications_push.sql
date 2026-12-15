-- Notifications push : chaque appareil connecté qui les accepte s'abonne.
-- L'abonnement suit la session : à la déconnexion, l'appareil ne reçoit plus rien
CREATE TABLE abonnement_push (
  endpoint text PRIMARY KEY CHECK (endpoint ~ '^https://' AND length(endpoint) <= 1000),
  session text NOT NULL REFERENCES session ON DELETE CASCADE,
  utilisateur uuid NOT NULL REFERENCES utilisateur ON DELETE CASCADE,
  p256dh text NOT NULL CHECK (length(p256dh) <= 200),
  auth text NOT NULL CHECK (length(auth) <= 100),
  cree_le timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON abonnement_push (utilisateur);
GRANT SELECT, INSERT, DELETE ON abonnement_push TO tricycles_app;

-- Chaque avis part une fois vers les appareils abonnés ; les anciens sont considérés comme partis
ALTER TABLE notification ADD COLUMN push_traite_le timestamptz;
UPDATE notification SET push_traite_le = cree_le;
CREATE INDEX ON notification (id) WHERE push_traite_le IS NULL;
GRANT UPDATE (push_traite_le) ON notification TO tricycles_app;
