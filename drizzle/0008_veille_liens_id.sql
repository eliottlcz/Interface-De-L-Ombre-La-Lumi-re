-- Rattrapage : le déclencheur de synchronisation lit la colonne id ; la table des liens de la veille doit en avoir une (idempotent).
ALTER TABLE watch_links ADD COLUMN IF NOT EXISTS id uuid NOT NULL DEFAULT gen_random_uuid();
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'watch_links_id_unique') THEN
    ALTER TABLE watch_links ADD CONSTRAINT watch_links_id_unique UNIQUE (id);
  END IF;
END $$;
