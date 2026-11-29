-- Veille & opportunités : événements surveillés (Paris/Île-de-France et Europe), liens vers les autres rubriques, journal des recherches.
CREATE TABLE watch_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope varchar(10) NOT NULL,
  title varchar(300) NOT NULL,
  description text,
  category varchar(40) NOT NULL DEFAULT 'autre',
  starts_on date NOT NULL,
  starts_time varchar(5),
  ends_on date,
  venue varchar(300),
  city varchar(120),
  country varchar(80),
  price_text varchar(200),
  is_free boolean,
  access_conditions text,
  registration_required boolean,
  registration_deadline date,
  website_url text,
  ticket_url text,
  sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  people jsonb NOT NULL DEFAULT '[]'::jsonb,
  editorial_interest text,
  interview_opportunities text,
  networking_potential text,
  partnership_potential text,
  scores jsonb NOT NULL DEFAULT '{}'::jsonb,
  priority smallint,
  priority_reason text,
  recommendation text,
  opportunity_types text[] NOT NULL DEFAULT '{}',
  status varchar(10) NOT NULL DEFAULT 'actif',
  status_note text,
  dedupe_key varchar(400) NOT NULL,
  origin varchar(10) NOT NULL DEFAULT 'ia',
  link_ok boolean,
  link_checked_at timestamptz,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_checked_at timestamptz NOT NULL DEFAULT now(),
  favorite boolean NOT NULL DEFAULT false,
  workflow varchar(20),
  attendees varchar(10),
  notes text,
  calendar_event_id uuid REFERENCES events(id) ON DELETE SET NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT watch_priority_range CHECK (priority IS NULL OR priority BETWEEN 1 AND 4),
  CONSTRAINT watch_scope_valid CHECK (scope IN ('paris','europe')),
  CONSTRAINT watch_status_valid CHECK (status IN ('actif','annule','reporte','archive')),
  CONSTRAINT watch_workflow_valid CHECK (workflow IS NULL OR workflow IN ('a_contacter','a_organiser','participation','participe')),
  CONSTRAINT watch_attendees_valid CHECK (attendees IS NULL OR attendees IN ('eliott','arthur','both'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX watch_events_dedupe_unique ON watch_events (dedupe_key);
--> statement-breakpoint
CREATE INDEX watch_events_date_idx ON watch_events (starts_on);
--> statement-breakpoint
CREATE INDEX watch_events_scope_idx ON watch_events (scope, status, starts_on);
--> statement-breakpoint
CREATE TABLE watch_links (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES watch_events(id) ON DELETE CASCADE,
  kind varchar(20) NOT NULL,
  ref_id uuid NOT NULL,
  label varchar(300),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, kind, ref_id),
  CONSTRAINT watch_links_id_unique UNIQUE (id),
  CONSTRAINT watch_link_kind_valid CHECK (kind IN ('tache','contact_rencontre','opportunite_crm'))
);
--> statement-breakpoint
CREATE TABLE watch_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_key varchar(60) NOT NULL,
  trigger varchar(10) NOT NULL DEFAULT 'cron',
  status varchar(20) NOT NULL,
  message text,
  found integer NOT NULL DEFAULT 0,
  added integer NOT NULL DEFAULT 0,
  updated integer NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
--> statement-breakpoint
CREATE INDEX watch_runs_started_idx ON watch_runs (started_at DESC);
--> statement-breakpoint
ALTER TABLE watch_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE watch_links ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE watch_runs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TRIGGER watch_events_realtime AFTER INSERT OR UPDATE OR DELETE ON watch_events FOR EACH ROW EXECUTE FUNCTION dlal_notify_change();
--> statement-breakpoint
CREATE TRIGGER watch_links_realtime AFTER INSERT OR UPDATE OR DELETE ON watch_links FOR EACH ROW EXECUTE FUNCTION dlal_notify_change();
