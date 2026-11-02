BEGIN;
CREATE TABLE IF NOT EXISTS design_agent_tasks (
  id uuid PRIMARY KEY,
  design_id uuid NOT NULL REFERENCES design_documents(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL CHECK(status IN ('running','waiting','completed','interrupted','failed')),
  context jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_design_agent_tasks_owner ON design_agent_tasks(design_id,actor_id,updated_at DESC);
CREATE TABLE IF NOT EXISTS design_agent_messages (
  id uuid PRIMARY KEY,
  task_id uuid NOT NULL REFERENCES design_agent_tasks(id) ON DELETE CASCADE,
  design_id uuid NOT NULL REFERENCES design_documents(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_hash text NOT NULL,
  message text NOT NULL,
  reply text NOT NULL DEFAULT '',
  status text NOT NULL CHECK(status IN ('running','completed','interrupted','failed')),
  error_code text,
  receipts jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- A document has one writer agent turn, including requests from another browser tab.
CREATE UNIQUE INDEX IF NOT EXISTS idx_design_agent_one_running ON design_agent_messages(design_id) WHERE status='running';
CREATE INDEX IF NOT EXISTS idx_design_agent_messages_task ON design_agent_messages(task_id,created_at);
GRANT SELECT,INSERT,UPDATE,DELETE ON design_agent_tasks,design_agent_messages TO pptx_studio;
COMMIT;
