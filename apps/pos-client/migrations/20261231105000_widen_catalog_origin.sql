-- Widen catalog_origin to support 3D vertical provenance keys (vertical:<profile>:<key>).
-- Fixes C4-BLOCKER-01 (SQLSTATE 22001 on 3D-composed tenant master_data seed).
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT table_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND column_name = 'catalog_origin'
      AND data_type = 'character varying'
      AND character_maximum_length IS NOT NULL
      AND character_maximum_length < 128
  LOOP
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN catalog_origin TYPE character varying(128)', r.table_name);
  END LOOP;
END $$;
