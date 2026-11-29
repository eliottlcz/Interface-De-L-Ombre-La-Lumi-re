-- Mise à jour complète : pipeline des invités, finances par payeur, tâches récurrentes et projets communs,
-- objectifs quotidiens, événements récurrents, idées dans les ressources, rattachement différé à Arthur.

-- 1. Pipeline des invités (état d'avancement réel)
CREATE TYPE pipeline_status AS ENUM ('a_demarcher','contact_envoye','en_attente_reponse','relance_a_effectuer','reponse_positive','interview_confirmee','interview_realisee','en_montage','montage_finalise','publiee','diffusion_a_terminer');
--> statement-breakpoint
ALTER TABLE contacts ADD COLUMN pipeline_status pipeline_status NOT NULL DEFAULT 'a_demarcher';
--> statement-breakpoint
UPDATE contacts SET pipeline_status = CASE category
  WHEN 'a_contacter' THEN 'a_demarcher'::pipeline_status
  WHEN 'mail_envoye' THEN 'en_attente_reponse'::pipeline_status
  WHEN 'a_relancer' THEN 'relance_a_effectuer'::pipeline_status
  ELSE 'interview_confirmee'::pipeline_status END;
--> statement-breakpoint
CREATE INDEX contacts_pipeline_idx ON contacts (pipeline_status);
--> statement-breakpoint

-- 2. Énumérations étendues
ALTER TYPE content_status ADD VALUE IF NOT EXISTS 'a_publier' AFTER 'a_valider';
--> statement-breakpoint
ALTER TYPE resource_section ADD VALUE IF NOT EXISTS 'idees';
--> statement-breakpoint
ALTER TYPE tx_type ADD VALUE IF NOT EXISTS 'remboursement';
--> statement-breakpoint

-- 3. Finances : payeur, bénéficiaire, part d'Eliott, montant ou date en attente
ALTER TABLE transactions ALTER COLUMN amount_cents DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE transactions ALTER COLUMN date DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE transactions ADD COLUMN paid_by varchar(10);
--> statement-breakpoint
ALTER TABLE transactions ADD COLUMN for_whom varchar(10) NOT NULL DEFAULT 'commun';
--> statement-breakpoint
ALTER TABLE transactions ADD COLUMN eliott_share_pct smallint NOT NULL DEFAULT 50;
--> statement-breakpoint
ALTER TABLE transactions ADD COLUMN amount_pending boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE transactions ADD CONSTRAINT tx_paid_by_valid CHECK (paid_by IS NULL OR paid_by IN ('eliott','arthur','commun'));
--> statement-breakpoint
ALTER TABLE transactions ADD CONSTRAINT tx_for_whom_valid CHECK (for_whom IN ('commun','eliott','arthur'));
--> statement-breakpoint
ALTER TABLE transactions ADD CONSTRAINT tx_share_valid CHECK (eliott_share_pct BETWEEN 0 AND 100);
--> statement-breakpoint
ALTER TABLE transactions ADD CONSTRAINT tx_amount_or_pending CHECK (amount_cents IS NOT NULL OR amount_pending);
--> statement-breakpoint

-- 4. Tâches : récurrence, projets communs (étapes), rappels persistants, rattachement différé
ALTER TABLE tasks ADD COLUMN kind varchar(12) NOT NULL DEFAULT 'tache';
--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN recurrence varchar(12) NOT NULL DEFAULT 'none';
--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN series_id uuid;
--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN parent_id uuid REFERENCES tasks(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN is_project boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN pending_owner_email varchar(320);
--> statement-breakpoint
ALTER TABLE tasks ADD CONSTRAINT tasks_kind_valid CHECK (kind IN ('tache','rappel'));
--> statement-breakpoint
ALTER TABLE tasks ADD CONSTRAINT tasks_recurrence_valid CHECK (recurrence IN ('none','daily','weekdays','weekly','monthly'));
--> statement-breakpoint
CREATE INDEX tasks_parent_idx ON tasks (parent_id);
--> statement-breakpoint

-- 5. Événements : récurrence hebdomadaire, réalisé, partagé, rattachement différé
ALTER TABLE events ADD COLUMN rrule varchar(120);
--> statement-breakpoint
ALTER TABLE events ADD COLUMN done boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE events ADD COLUMN shared boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE events ADD COLUMN pending_owner_email varchar(320);
--> statement-breakpoint
ALTER TABLE events ADD COLUMN content_id uuid REFERENCES contents(id) ON DELETE SET NULL;
--> statement-breakpoint

-- 6. Contenus : rattachement différé
ALTER TABLE contents ADD COLUMN pending_owner_email varchar(320);
--> statement-breakpoint

-- 7. Objectifs quotidiens (suivis automatiquement depuis le CRM)
CREATE TABLE objectives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title varchar(300) NOT NULL,
  owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
  pending_owner_email varchar(320),
  metric varchar(30) NOT NULL DEFAULT 'nouveaux_contacts',
  target integer NOT NULL CHECK (target > 0),
  period varchar(10) NOT NULL DEFAULT 'jour',
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  automation_key varchar(200)
);
--> statement-breakpoint
CREATE UNIQUE INDEX objectives_automation_unique ON objectives (automation_key) WHERE automation_key IS NOT NULL;
--> statement-breakpoint
ALTER TABLE objectives ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TRIGGER objectives_realtime AFTER INSERT OR UPDATE OR DELETE ON objectives FOR EACH ROW EXECUTE FUNCTION dlal_notify_change();
--> statement-breakpoint

-- 8. Ressources : liens multiples (références)
ALTER TABLE resources ADD COLUMN links jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint

-- 9. Journal des données initiales appliquées (idempotence)
CREATE TABLE data_imports (
  key varchar(120) PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now(),
  report jsonb NOT NULL DEFAULT '{}'::jsonb
);
--> statement-breakpoint
ALTER TABLE data_imports ENABLE ROW LEVEL SECURITY;
