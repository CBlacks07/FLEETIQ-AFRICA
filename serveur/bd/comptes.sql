-- À lancer une fois par l'administrateur de Postgres, avant la première migration :
-- psql -U postgres -v mdp_admin=... -v mdp_app=... -f bd/comptes.sql
-- tricycles_admin possède les tables, tricycles_app est utilisé par le serveur
CREATE ROLE tricycles_admin LOGIN PASSWORD :'mdp_admin';
CREATE ROLE tricycles_app LOGIN PASSWORD :'mdp_app';
CREATE DATABASE tricycles OWNER tricycles_admin;
REVOKE ALL ON DATABASE tricycles FROM PUBLIC;
GRANT CONNECT ON DATABASE tricycles TO tricycles_app;
