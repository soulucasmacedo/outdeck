BEGIN;
CREATE TABLE IF NOT EXISTS design_documents (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  document jsonb NOT NULL CHECK (document->>'schema' = 'outdeck.design/1'),
  version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((document->>'version')::integer = version)
);
CREATE INDEX IF NOT EXISTS idx_design_documents_updated ON design_documents(updated_at DESC);
CREATE TABLE IF NOT EXISTS design_receipts (
  operation_id uuid PRIMARY KEY,
  design_id uuid NOT NULL REFERENCES design_documents(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  request_hash text NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS design_history (
  seq bigserial PRIMARY KEY,
  operation_id uuid NOT NULL UNIQUE REFERENCES design_receipts(operation_id) ON DELETE CASCADE,
  design_id uuid NOT NULL REFERENCES design_documents(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_kind text NOT NULL CHECK (actor_kind IN ('user','agent','system')),
  task_id uuid,
  summary text NOT NULL,
  operations jsonb NOT NULL,
  inverse jsonb NOT NULL,
  state text NOT NULL DEFAULT 'applied' CHECK (state IN ('applied','undone','discarded')),
  version integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_design_history_cursor ON design_history(design_id,seq DESC);
GRANT SELECT,INSERT,UPDATE,DELETE ON design_documents,design_receipts,design_history TO pptx_studio;
GRANT USAGE,SELECT ON SEQUENCE design_history_seq_seq TO pptx_studio;
COMMIT;
