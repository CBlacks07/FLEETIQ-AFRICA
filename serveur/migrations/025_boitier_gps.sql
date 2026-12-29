-- Boîtier GPS de chaque moto : son IMEI et le numéro de sa puce, à qui on envoie les commandes par SMS.
-- Un boîtier ne sert qu'à une moto ; on peut le changer quand il est remplacé
ALTER TABLE moto RENAME COLUMN gps_id TO gps_imei;
ALTER TABLE moto ADD CONSTRAINT moto_gps_imei_check CHECK (gps_imei ~ '^[0-9]{15,16}$');
ALTER TABLE moto ADD COLUMN gps_puce text CHECK (gps_puce ~ '^\+[0-9]{8,15}$');
CREATE UNIQUE INDEX moto_gps_imei_unique ON moto (gps_imei) WHERE gps_imei IS NOT NULL;
CREATE UNIQUE INDEX moto_gps_puce_unique ON moto (gps_puce) WHERE gps_puce IS NOT NULL;
GRANT UPDATE (gps_imei, gps_puce) ON moto TO tricycles_app;
