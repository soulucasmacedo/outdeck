BEGIN;
ALTER TABLE design_agent_messages DROP CONSTRAINT IF EXISTS design_agent_messages_status_check;
ALTER TABLE design_agent_messages ADD CONSTRAINT design_agent_messages_status_check CHECK(status IN ('running','completed','partial','interrupted','failed'));
CREATE TABLE IF NOT EXISTS design_edit_reviews (
 review_key text PRIMARY KEY CHECK (review_key ~ '^[a-f0-9]{64}$'),
 design_id uuid NOT NULL REFERENCES design_documents(id) ON DELETE CASCADE,
 actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 task_id uuid NOT NULL REFERENCES design_agent_tasks(id) ON DELETE CASCADE,
 contract_id uuid NOT NULL,
 artboard_id text NOT NULL,
 before_hash text NOT NULL,
 after_hash text NOT NULL,
 model text NOT NULL,
 status text NOT NULL CHECK(status IN ('attempted','completed','failed','unknown')),
 result jsonb,
 usage jsonb,
 error_code text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS design_edit_reviews_budget ON design_edit_reviews(created_at);
CREATE INDEX IF NOT EXISTS design_edit_reviews_document ON design_edit_reviews(design_id,actor_id,contract_id);
GRANT SELECT,INSERT,UPDATE,DELETE ON design_edit_reviews TO pptx_studio;
COMMIT;
