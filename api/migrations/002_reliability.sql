BEGIN;
CREATE TABLE IF NOT EXISTS agent_plans (
  id uuid PRIMARY KEY,
  presentation_id uuid NOT NULL REFERENCES presentations(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  turn_id uuid NOT NULL,
  request text NOT NULL,
  reply text NOT NULL,
  summary text NOT NULL,
  mode text NOT NULL DEFAULT 'edit',
  global_commands jsonb NOT NULL DEFAULT '[]',
  steps jsonb NOT NULL,
  next_step integer NOT NULL DEFAULT 0,
  expected_version integer NOT NULL,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','paused','completed','cancelled')),
  error_code text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_agent_plans_presentation ON agent_plans(presentation_id, updated_at DESC);
ALTER TABLE agent_plans ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'edit';
CREATE TABLE IF NOT EXISTS export_tasks (
  job_id uuid PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
  render_request jsonb NOT NULL,
  snapshot jsonb NOT NULL,
  render_result jsonb,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','running','completed','failed')),
  attempts integer NOT NULL DEFAULT 0,
  run_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  last_error text,
  failure_message text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_export_tasks_ready ON export_tasks(state,run_at);
ALTER TABLE export_tasks ADD COLUMN IF NOT EXISTS failure_message text;
CREATE TABLE IF NOT EXISTS document_checkpoints (
  id bigserial PRIMARY KEY,
  presentation_id uuid NOT NULL REFERENCES presentations(id) ON DELETE CASCADE,
  version integer NOT NULL,
  doc jsonb NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON agent_plans, document_checkpoints, export_tasks TO pptx_studio;
GRANT USAGE, SELECT ON SEQUENCE document_checkpoints_id_seq TO pptx_studio;
COMMIT;
