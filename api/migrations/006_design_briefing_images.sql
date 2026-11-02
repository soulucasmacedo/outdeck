BEGIN;
CREATE TABLE IF NOT EXISTS design_briefing_images (
  id uuid PRIMARY KEY,
  design_id uuid NOT NULL REFERENCES design_documents(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  mime text NOT NULL CHECK(mime IN ('image/png','image/jpeg','image/webp')),
  sha256 text NOT NULL,
  data bytea NOT NULL CHECK(octet_length(data)>0 AND octet_length(data)<=2097152),
  analysis jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(design_id,actor_id,sha256)
);
CREATE TABLE IF NOT EXISTS design_briefing_jobs (
  message_id uuid PRIMARY KEY REFERENCES design_agent_messages(id) ON DELETE CASCADE,
  image_id uuid NOT NULL REFERENCES design_briefing_images(id) ON DELETE CASCADE,
  status text NOT NULL CHECK(status IN ('attempted','completed','failed','unknown')),
  error_code text,
  usage jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_briefing_image_attempt ON design_briefing_jobs(image_id) WHERE status='attempted';
CREATE INDEX IF NOT EXISTS idx_briefing_daily_jobs ON design_briefing_jobs(created_at);
ALTER TABLE design_agent_messages ADD COLUMN IF NOT EXISTS attachment_ids jsonb NOT NULL DEFAULT '[]';
GRANT SELECT,INSERT,UPDATE,DELETE ON design_briefing_images,design_briefing_jobs TO pptx_studio;
COMMIT;
