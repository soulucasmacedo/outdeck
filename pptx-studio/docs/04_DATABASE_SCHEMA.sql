-- ============================================================================
-- PPTX Studio - PostgreSQL Relational Database Schema
-- Version: 1.0.0 (MVP)
-- Target: PostgreSQL 15+
-- ============================================================================

-- Enable pgcrypto for UUID v4 generation
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- ENUM TYPES
-- ============================================================================

CREATE TYPE user_role AS ENUM ('admin', 'member', 'viewer');

CREATE TYPE presentation_status AS ENUM ('draft', 'generating', 'ready', 'failed');
COMMENT ON TYPE presentation_status IS 
'Estado de alto nível da apresentação:
draft = sem revisão consolidada e sem job ativo;
generating = job ativo em processamento;
ready = existe uma revisão consolidada disponível, independentemente do resultado da última tentativa;
failed = não existe revisão consolidada e a última tentativa terminou em erro ou timeout.';


CREATE TYPE job_type_enum AS ENUM (
    'generate_full_deck',
    'expand_outline',
    'rerender_pptx'
);

CREATE TYPE job_status_enum AS ENUM (
    'QUEUED',
    'DISPATCHED',
    'GENERATING_OUTLINE',
    'EXPANDING_SLIDES',
    'WAITING_FOR_ASSETS',
    'RENDERING_PPTX',
    'GENERATING_PREVIEWS',
    'PERSISTING_RESULTS',
    'COMPLETED',
    'RETRYING',
    'FAILED',
    'CANCELLED',
    'TIMED_OUT'
);

CREATE TYPE layout_type_enum AS ENUM (
    'title_slide',
    'bullet_points',
    'two_columns',
    'stat_highlight',
    'quote',
    'table_grid',
    'closing_slide'
);

CREATE TYPE generated_file_type AS ENUM (
    'pptx',
    'pdf',
    'slide_thumbnail',
    'full_preview_zip'
);

CREATE TYPE asset_type_enum AS ENUM (
    'logo',
    'image',
    'icon',
    'background',
    'template_base'
);

-- ============================================================================
-- TABLE: users
-- ============================================================================
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    name VARCHAR(150) NOT NULL,
    role user_role NOT NULL DEFAULT 'member',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE users IS 'Usuários internos com acesso à plataforma PPTX Studio.';
COMMENT ON COLUMN users.role IS 'Nível de permissão (admin, member, viewer).';

-- ============================================================================
-- TABLE: projects
-- ============================================================================
CREATE TABLE projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    name VARCHAR(200) NOT NULL,
    description TEXT,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE projects IS 'Projetos organizacionais para agrupamento de apresentações e assets.';
COMMENT ON COLUMN projects.settings IS 'Configurações do projeto (ex: brand guidelines padrão, restrições).';

-- ============================================================================
-- TABLE: presentations
-- ============================================================================
CREATE TABLE presentations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    current_revision_id UUID, -- Foreign key adicionada via ALTER TABLE após criação de revisions
    active_job_id UUID, -- Foreign key adicionada via ALTER TABLE após criação de jobs
    title VARCHAR(255) NOT NULL,
    theme_config JSONB NOT NULL DEFAULT '{
        "primary_color": "#0F172A",
        "secondary_color": "#3B82F6",
        "accent_color": "#10B981",
        "background_color": "#FFFFFF",
        "font_header": "Inter",
        "font_body": "Inter",
        "aspect_ratio": "16:9"
    }'::jsonb,
    status presentation_status NOT NULL DEFAULT 'draft',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE presentations IS 'Metadados e configurações visuais de uma apresentação.';
COMMENT ON COLUMN presentations.current_revision_id IS 'Ponteiro para a revisão consolidada atualmente ativa.';
COMMENT ON COLUMN presentations.active_job_id IS 'Ponteiro para o job de geração atualmente em execução (NULL quando ocioso).';
COMMENT ON COLUMN presentations.theme_config IS 'Paleta de cores, tipografia e aspect ratio do deck.';

-- ============================================================================
-- TABLE: revisions
-- ============================================================================
CREATE TABLE revisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    presentation_id UUID NOT NULL REFERENCES presentations(id) ON DELETE CASCADE,
    revision_number INT NOT NULL,
    change_summary VARCHAR(255) NOT NULL DEFAULT 'Initial creation',
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    snapshot_spec JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_presentation_revision UNIQUE (presentation_id, revision_number)
);

COMMENT ON TABLE revisions IS 'Snapshots imutáveis das especificações dos slides para auditoria e rollback.';
COMMENT ON COLUMN revisions.snapshot_spec IS 'Array completo com o JSON de todas as slide_specs daquela versão.';

-- Link current_revision_id FK agora que revisions existe
ALTER TABLE presentations 
ADD CONSTRAINT fk_presentation_current_revision 
FOREIGN KEY (current_revision_id) REFERENCES revisions(id) ON DELETE SET NULL;


-- ============================================================================
-- TABLE: assets
-- ============================================================================
CREATE TABLE assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    filename VARCHAR(255) NOT NULL,
    file_type asset_type_enum NOT NULL,
    mime_type VARCHAR(100) NOT NULL,
    file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
    storage_path VARCHAR(500) NOT NULL UNIQUE,
    checksum_sha256 CHAR(64) NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE assets IS 'Biblioteca de arquivos e mídias reutilizáveis (logos, ícones, fundos).';
COMMENT ON COLUMN assets.storage_path IS 'Caminho físico no volume Docker compartilhado (/data/assets/...).';

-- ============================================================================
-- TABLE: slide_specs
-- ============================================================================
CREATE TABLE slide_specs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    presentation_id UUID NOT NULL REFERENCES presentations(id) ON DELETE CASCADE,
    revision_id UUID NOT NULL REFERENCES revisions(id) ON DELETE CASCADE,
    slide_index INT NOT NULL CHECK (slide_index >= 0),
    layout_type layout_type_enum NOT NULL,
    title VARCHAR(255) NOT NULL,
    subtitle VARCHAR(255),
    structured_content JSONB NOT NULL DEFAULT '{}'::jsonb,
    speaker_notes TEXT,
    asset_mappings JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_revision_slide_index UNIQUE (revision_id, slide_index)
);

COMMENT ON TABLE slide_specs IS 'Especificação semântica e visual de cada slide em uma revisão.';
COMMENT ON COLUMN slide_specs.structured_content IS 'Conteúdo tipado (bullets, colunas, métricas numéricas, tabelas).';
COMMENT ON COLUMN slide_specs.asset_mappings IS 'Mapeamento de placeholders do layout para IDs de assets.';

-- ============================================================================
-- TABLE: jobs
-- ============================================================================
CREATE TABLE jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    presentation_id UUID NOT NULL REFERENCES presentations(id) ON DELETE CASCADE,
    revision_id UUID REFERENCES revisions(id) ON DELETE SET NULL,
    job_type job_type_enum NOT NULL DEFAULT 'generate_full_deck',
    status job_status_enum NOT NULL DEFAULT 'QUEUED',
    priority INT NOT NULL DEFAULT 10,
    progress_percentage INT NOT NULL DEFAULT 0 CHECK (progress_percentage BETWEEN 0 AND 100),
    current_step VARCHAR(100) NOT NULL DEFAULT 'Job enfileirado',
    error_code VARCHAR(80),
    error_message TEXT,
    retry_count INT NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
    max_retries INT NOT NULL DEFAULT 3 CHECK (max_retries >= 0),
    input_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    result_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE jobs IS 'Fila e ciclo de vida de processamento assíncrono de geração de decks.';
COMMENT ON COLUMN jobs.input_payload IS 'Parâmetros recebidos (prompt, tom, audiência, número de slides).';

-- Link active_job_id FK agora que jobs existe
ALTER TABLE presentations 
ADD CONSTRAINT fk_presentation_active_job 
FOREIGN KEY (active_job_id) REFERENCES jobs(id) ON DELETE SET NULL;

-- ============================================================================
-- TABLE: generated_files
-- ============================================================================
CREATE TABLE generated_files (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    presentation_id UUID NOT NULL REFERENCES presentations(id) ON DELETE CASCADE,
    revision_id UUID NOT NULL REFERENCES revisions(id) ON DELETE CASCADE,
    job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    file_type generated_file_type NOT NULL,
    slide_index INT CHECK (slide_index >= 0),
    file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
    storage_path VARCHAR(500) NOT NULL UNIQUE,
    checksum_sha256 CHAR(64) NOT NULL,
    download_url VARCHAR(500) NOT NULL,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE generated_files IS 'Arquivos binários finais gerados (.pptx, .pdf, thumbnails de slides).';

-- ============================================================================
-- TABLE: job_events
-- ============================================================================
CREATE TABLE job_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    event_type VARCHAR(100) NOT NULL,
    status job_status_enum NOT NULL,
    step_name VARCHAR(100) NOT NULL,
    message TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE job_events IS 'Log imutável de transições e passos de execução de um job.';

-- ============================================================================
-- INDEXES FOR QUERY OPTIMIZATION
-- ============================================================================

-- Users
CREATE INDEX idx_users_email ON users(email);

-- Projects
CREATE INDEX idx_projects_user_id ON projects(user_id);
CREATE INDEX idx_projects_created_at ON projects(created_at DESC);

-- Presentations
CREATE INDEX idx_presentations_project_id ON presentations(project_id);
CREATE INDEX idx_presentations_status ON presentations(status);
CREATE INDEX idx_presentations_current_revision ON presentations(current_revision_id);
CREATE INDEX idx_presentations_active_job ON presentations(active_job_id);

-- Revisions
CREATE INDEX idx_revisions_presentation_id ON revisions(presentation_id);
CREATE INDEX idx_revisions_created_at ON revisions(created_at DESC);
CREATE INDEX idx_revisions_snapshot_gin ON revisions USING gin(snapshot_spec);

-- Slide Specs
CREATE INDEX idx_slide_specs_revision_id ON slide_specs(revision_id);
CREATE INDEX idx_slide_specs_presentation_id ON slide_specs(presentation_id);
CREATE INDEX idx_slide_specs_content_gin ON slide_specs USING gin(structured_content);

-- Jobs
CREATE INDEX idx_jobs_presentation_id ON jobs(presentation_id);
CREATE INDEX idx_jobs_status ON jobs(status);
CREATE INDEX idx_jobs_created_at ON jobs(created_at DESC);
CREATE INDEX idx_jobs_status_priority ON jobs(status, priority DESC, created_at ASC);

-- Generated Files
CREATE INDEX idx_generated_files_presentation_id ON generated_files(presentation_id);
CREATE INDEX idx_generated_files_revision_id ON generated_files(revision_id);
CREATE INDEX idx_generated_files_job_id ON generated_files(job_id);
CREATE INDEX idx_generated_files_file_type ON generated_files(file_type);

-- Job Events
CREATE INDEX idx_job_events_job_id_created_at ON job_events(job_id, created_at ASC);

-- Assets
CREATE INDEX idx_assets_project_id ON assets(project_id);
CREATE INDEX idx_assets_checksum ON assets(checksum_sha256);

-- ============================================================================
-- TRIGGERS: Automatic updated_at timestamps
-- ============================================================================

CREATE OR REPLACE FUNCTION update_timestamp_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_users_updated_at
BEFORE UPDATE ON users
FOR EACH ROW
EXECUTE FUNCTION update_timestamp_column();

CREATE TRIGGER trg_projects_updated_at
BEFORE UPDATE ON projects
FOR EACH ROW
EXECUTE FUNCTION update_timestamp_column();

CREATE TRIGGER trg_presentations_updated_at
BEFORE UPDATE ON presentations
FOR EACH ROW
EXECUTE FUNCTION update_timestamp_column();

CREATE TRIGGER trg_jobs_updated_at
BEFORE UPDATE ON jobs
FOR EACH ROW
EXECUTE FUNCTION update_timestamp_column();

-- ============================================================================
-- TRIGGER: Validate allowed job status transitions and enforce immutability
-- ============================================================================

CREATE OR REPLACE FUNCTION validate_job_status_transition()
RETURNS TRIGGER AS $$
BEGIN
    -- Se o status não foi alterado, permite a atualização de outros campos
    IF OLD.status = NEW.status THEN
        RETURN NEW;
    END IF;

    -- Estados terminais são estritamente imutáveis: não podem transicionar para nenhum outro estado
    IF OLD.status IN ('COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT') THEN
        RAISE EXCEPTION 
            'Terminal job state % cannot be transitioned to % for job %',
            OLD.status, NEW.status, OLD.id
            USING ERRCODE = '23514';
    END IF;

    -- Validação da matriz de transições permitidas
    -- O watchdog de inatividade pode transicionar qualquer estado operacional não-terminal para TIMED_OUT
    IF NOT (
        (OLD.status = 'QUEUED' AND NEW.status IN ('DISPATCHED', 'CANCELLED', 'FAILED', 'TIMED_OUT')) OR
        (OLD.status = 'DISPATCHED' AND NEW.status IN ('GENERATING_OUTLINE', 'CANCELLED', 'FAILED', 'TIMED_OUT')) OR
        (OLD.status = 'GENERATING_OUTLINE' AND NEW.status IN ('EXPANDING_SLIDES', 'RETRYING', 'CANCELLED', 'FAILED', 'TIMED_OUT')) OR
        (OLD.status = 'EXPANDING_SLIDES' AND NEW.status IN ('WAITING_FOR_ASSETS', 'RETRYING', 'CANCELLED', 'FAILED', 'TIMED_OUT')) OR
        (OLD.status = 'WAITING_FOR_ASSETS' AND NEW.status IN ('RENDERING_PPTX', 'CANCELLED', 'FAILED', 'TIMED_OUT')) OR
        (OLD.status = 'RENDERING_PPTX' AND NEW.status IN ('GENERATING_PREVIEWS', 'RETRYING', 'CANCELLED', 'FAILED', 'TIMED_OUT')) OR
        (OLD.status = 'GENERATING_PREVIEWS' AND NEW.status IN ('PERSISTING_RESULTS', 'CANCELLED', 'FAILED', 'TIMED_OUT')) OR
        (OLD.status = 'PERSISTING_RESULTS' AND NEW.status IN ('COMPLETED', 'FAILED', 'TIMED_OUT')) OR
        (OLD.status = 'RETRYING' AND NEW.status IN ('DISPATCHED', 'FAILED', 'CANCELLED', 'TIMED_OUT'))
    ) THEN
        RAISE EXCEPTION 
            'Invalid job state transition: % -> % for job %',
            OLD.status, NEW.status, OLD.id
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_jobs_validate_status_transition
BEFORE UPDATE OF status ON jobs
FOR EACH ROW
EXECUTE FUNCTION validate_job_status_transition();

-- ============================================================================
-- TRIGGER: Automatic projection from jobs.status to presentations.status
-- ============================================================================

CREATE OR REPLACE FUNCTION sync_presentation_status_from_job()
RETURNS TRIGGER AS $$
DECLARE
    v_has_revision BOOLEAN;
BEGIN
    -- Regra 1: Apenas o job ativo pode alterar o estado macro da apresentação.
    -- Jobs obsoletos ou callbacks atrasados são descartados para evitar condições de corrida.
    IF NOT EXISTS (
        SELECT 1
        FROM presentations
        WHERE id = NEW.presentation_id
          AND active_job_id = NEW.id
    ) THEN
        RETURN NEW;
    END IF;

    -- Regra 2: Estados intermediários projetam 'generating'
    IF NEW.status IN (
        'QUEUED',
        'DISPATCHED',
        'GENERATING_OUTLINE',
        'EXPANDING_SLIDES',
        'WAITING_FOR_ASSETS',
        'RENDERING_PPTX',
        'GENERATING_PREVIEWS',
        'PERSISTING_RESULTS',
        'RETRYING'
    ) THEN
        UPDATE presentations 
        SET status = 'generating', updated_at = NOW() 
        WHERE id = NEW.presentation_id;
        
    ELSIF NEW.status = 'COMPLETED' THEN
        -- Ao concluir com sucesso, a apresentação fica 'ready' e o active_job_id é desocupado
        UPDATE presentations 
        SET status = 'ready', active_job_id = NULL, updated_at = NOW() 
        WHERE id = NEW.presentation_id;
        
    ELSIF NEW.status IN ('FAILED', 'TIMED_OUT') THEN
        -- Política de Resiliência: Se já havia uma revisão estável prévia, mantém 'ready'
        -- para que o usuário não perca acesso ao deck existente. Se virgem, marca 'failed'.
        SELECT (current_revision_id IS NOT NULL) INTO v_has_revision 
        FROM presentations 
        WHERE id = NEW.presentation_id;
        
        UPDATE presentations 
        SET 
            status = CASE 
                WHEN v_has_revision THEN 'ready'::presentation_status 
                ELSE 'failed'::presentation_status 
            END,
            active_job_id = NULL,
            updated_at = NOW() 
        WHERE id = NEW.presentation_id;
        
    ELSIF NEW.status = 'CANCELLED' THEN
        -- Ao cancelar: se existia revisão anterior -> 'ready'; se virgem -> 'draft'
        SELECT (current_revision_id IS NOT NULL) INTO v_has_revision 
        FROM presentations 
        WHERE id = NEW.presentation_id;
        
        UPDATE presentations 
        SET 
            status = CASE 
                WHEN v_has_revision THEN 'ready'::presentation_status 
                ELSE 'draft'::presentation_status 
            END,
            active_job_id = NULL,
            updated_at = NOW() 
        WHERE id = NEW.presentation_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_jobs_sync_presentation_status
AFTER INSERT OR UPDATE OF status ON jobs
FOR EACH ROW
EXECUTE FUNCTION sync_presentation_status_from_job();



