-- Où et quand les conducteurs remettent leurs espèces, affiché dans leur espace
ALTER TABLE parametres ADD COLUMN collecte text NOT NULL DEFAULT '';
GRANT UPDATE (collecte) ON parametres TO tricycles_app;
