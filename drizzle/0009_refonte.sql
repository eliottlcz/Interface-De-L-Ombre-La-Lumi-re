-- Refonte : idées manuelles de l'équipe, documents financiers à intégrer, nouveaux types d'événements, rubriques de ressources.
CREATE TABLE team_ideas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title varchar(300) NOT NULL,
  description text,
  category varchar(60),
  author_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX team_ideas_created_idx ON team_ideas (created_at);
--> statement-breakpoint
ALTER TABLE team_ideas ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TRIGGER team_ideas_realtime AFTER INSERT OR UPDATE OR DELETE ON team_ideas FOR EACH ROW EXECUTE FUNCTION dlal_notify_change();
--> statement-breakpoint
CREATE TABLE finance_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title varchar(300) NOT NULL,
  kind varchar(30) NOT NULL DEFAULT 'facture',
  status varchar(12) NOT NULL DEFAULT 'a_recevoir',
  owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
  episode_id uuid REFERENCES episodes(id) ON DELETE SET NULL,
  due_date date,
  note text,
  automation_key varchar(120),
  added_by uuid REFERENCES users(id) ON DELETE SET NULL,
  added_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT finance_documents_status_valid CHECK (status IN ('a_recevoir','a_integrer','integree'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX finance_documents_key_unique ON finance_documents (automation_key) WHERE automation_key IS NOT NULL;
--> statement-breakpoint
ALTER TABLE finance_documents ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TRIGGER finance_documents_realtime AFTER INSERT OR UPDATE OR DELETE ON finance_documents FOR EACH ROW EXECUTE FUNCTION dlal_notify_change();
--> statement-breakpoint
ALTER TYPE event_type ADD VALUE IF NOT EXISTS 'rappel';
--> statement-breakpoint
ALTER TYPE event_type ADD VALUE IF NOT EXISTS 'rendez_vous';
--> statement-breakpoint
ALTER TYPE event_type ADD VALUE IF NOT EXISTS 'echeance';
--> statement-breakpoint
ALTER TYPE resource_section ADD VALUE IF NOT EXISTS 'miniatures';
--> statement-breakpoint
ALTER TYPE resource_section ADD VALUE IF NOT EXISTS 'financier';
--> statement-breakpoint
ALTER TABLE watch_events
  ADD COLUMN accreditation_status varchar(12),
  ADD COLUMN press_contact text,
  ADD COLUMN press_url text,
  ADD COLUMN press_deadline date,
  ADD COLUMN press_conditions text,
  ADD COLUMN accreditation_workflow varchar(20),
  ADD CONSTRAINT watch_accreditation_status_valid CHECK (accreditation_status IS NULL OR accreditation_status IN ('ouvert','a_venir','ferme','indisponible')),
  ADD CONSTRAINT watch_accreditation_workflow_valid CHECK (accreditation_workflow IS NULL OR accreditation_workflow IN ('a_contacter','demande_envoyee','en_attente','acceptee','refusee'));
