BEGIN;
CREATE TABLE IF NOT EXISTS design_references (
  id uuid PRIMARY KEY,
  created_by uuid NOT NULL REFERENCES users(id),
  updated_by uuid NOT NULL REFERENCES users(id),
  title text NOT NULL,
  original jsonb NOT NULL,
  content jsonb NOT NULL,
  source_hash text NOT NULL UNIQUE,
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','needs_review','published','archived')),
  thumbnail_asset_id uuid,
  published_by uuid REFERENCES users(id),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_design_references_status ON design_references(status,updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_design_references_search ON design_references USING gin(to_tsvector('simple',title || ' ' || content::text));
CREATE TABLE IF NOT EXISTS design_reference_versions (
  reference_id uuid NOT NULL REFERENCES design_references(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  actor_id uuid NOT NULL REFERENCES users(id),
  content jsonb NOT NULL,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(reference_id,revision)
);
CREATE OR REPLACE FUNCTION record_design_reference_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO design_reference_versions(reference_id,revision,actor_id,content,status)
    VALUES(NEW.id,NEW.revision,NEW.updated_by,NEW.content,NEW.status) ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS design_reference_version ON design_references;
CREATE TRIGGER design_reference_version AFTER INSERT OR UPDATE ON design_references FOR EACH ROW EXECUTE FUNCTION record_design_reference_version();
CREATE TABLE IF NOT EXISTS design_reference_jobs (
  id uuid PRIMARY KEY,
  reference_id uuid NOT NULL REFERENCES design_references(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  revision integer NOT NULL,
  mode text NOT NULL CHECK(mode IN ('text','vision')),
  status text NOT NULL CHECK(status IN ('attempted','completed','failed','unknown')),
  error_code text,
  usage jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_reference_one_attempt ON design_reference_jobs(reference_id) WHERE status='attempted';
CREATE INDEX IF NOT EXISTS idx_reference_daily_jobs ON design_reference_jobs(created_at);
GRANT SELECT,INSERT,UPDATE ON design_references,design_reference_jobs TO pptx_studio;
GRANT SELECT,INSERT ON design_reference_versions TO pptx_studio;
COMMIT;
