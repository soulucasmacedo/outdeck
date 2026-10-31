-- OutDeck Studio: editable documents, operation log and agent chat.
-- Additive only. Run as the database owner; grants give the application role access.
BEGIN;

CREATE TABLE IF NOT EXISTS documents (
  presentation_id uuid PRIMARY KEY REFERENCES presentations(id) ON DELETE CASCADE,
  version integer NOT NULL DEFAULT 0,
  doc jsonb NOT NULL,
  base_revision_id uuid REFERENCES revisions(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One row per applied batch ("turn"). kind=undo/redo rows point at the turn they reverse/replay.
CREATE TABLE IF NOT EXISTS document_ops (
  id bigserial PRIMARY KEY,
  presentation_id uuid NOT NULL REFERENCES presentations(id) ON DELETE CASCADE,
  version integer NOT NULL,
  turn_id uuid NOT NULL,
  kind text NOT NULL DEFAULT 'edit' CHECK (kind IN ('edit', 'undo', 'redo')),
  target_turn uuid,
  actor_kind text NOT NULL CHECK (actor_kind IN ('user', 'agent', 'system')),
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  commands jsonb NOT NULL,
  inverse jsonb NOT NULL,
  summary text NOT NULL DEFAULT '',
  undone_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (presentation_id, version)
);
CREATE INDEX IF NOT EXISTS idx_document_ops_presentation ON document_ops (presentation_id, id DESC);

CREATE TABLE IF NOT EXISTS chat_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  presentation_id uuid NOT NULL REFERENCES presentations(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_presentation ON chat_sessions (presentation_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL,
  turn_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages (session_id, created_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON documents, document_ops, chat_sessions, chat_messages TO pptx_studio;
GRANT USAGE, SELECT ON SEQUENCE document_ops_id_seq TO pptx_studio;

COMMIT;
