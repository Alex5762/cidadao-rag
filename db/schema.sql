CREATE EXTENSION IF NOT EXISTS vector;

-- Tier de visibilidade controla o que cada papel pode recuperar.
DO $$ BEGIN
  CREATE TYPE chunk_tier AS ENUM ('visitante', 'assinante', 'admin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS documentos (
  id           bigserial PRIMARY KEY,
  fonte        text NOT NULL,            -- 'planalto_lei' | 'camara_proposicao' | 'ibge_serie'
  uri_oficial  text NOT NULL UNIQUE,     -- LexML / API IBGE / Planalto
  titulo       text NOT NULL,
  publicado_em date,
  coletado_em  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS trechos (
  id            bigserial PRIMARY KEY,
  documento_id  bigint NOT NULL REFERENCES documentos(id) ON DELETE CASCADE,
  ordinal       int NOT NULL,
  texto         text NOT NULL,
  conteudo_hash text NOT NULL,           -- sha256 do texto: carga incremental
  tier          chunk_tier NOT NULL DEFAULT 'visitante',
  -- BM25 lexical (Fase 3)
  tsv           tsvector GENERATED ALWAYS AS (
                  setweight(to_tsvector('portuguese', texto), 'A')
                ) STORED,
  -- Denso (Fase 2b) — dimensão conforme modelo de embedding escolhido
  embedding     vector(768),
  embedding_model text,
  embedding_fingerprint text,
  UNIQUE (documento_id, ordinal)
);

-- Evolução idempotente para bancos criados antes do rastreamento de embeddings.
ALTER TABLE trechos
  ADD COLUMN IF NOT EXISTS embedding_model text;
ALTER TABLE trechos
  ADD COLUMN IF NOT EXISTS embedding_fingerprint text;

-- Vetores existentes foram gerados pelo perfil fixo do loader anterior.
-- Identifica esses vetores sem recalculá-los; só preenche metadados ausentes.
UPDATE trechos
SET embedding_model = 'gemini-embedding-001',
    embedding_fingerprint = '7926e0d20adff12e9923fa9e570a4d7a7c6d1658ab06d74e49ca12dd4d2fa068'
WHERE embedding IS NOT NULL
  AND embedding_model IS NULL
  AND embedding_fingerprint IS NULL;

CREATE INDEX IF NOT EXISTS trechos_tsv_idx  ON trechos USING gin (tsv);
CREATE INDEX IF NOT EXISTS trechos_hnsw_idx ON trechos USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS trechos_tier_idx ON trechos (tier);

-- Golden set de avaliação (Fase 3): pergunta -> ids de trechos aceitáveis.
-- Roda no CI de PR sem chave de LLM (mede apenas recuperacao).
CREATE TABLE IF NOT EXISTS eval_golden (
  id               bigserial PRIMARY KEY,
  pergunta         text NOT NULL,
  esperado_trechos bigint[] NOT NULL,
  tier_do_usuario  chunk_tier NOT NULL DEFAULT 'visitante',
  criado_em        timestamptz NOT NULL DEFAULT now()
);

-- Registro de custo/latência por consulta (Fase 5 -> painel).
CREATE TABLE IF NOT EXISTS query_log (
  id            bigserial PRIMARY KEY,
  usuario_hash  text,
  papel         chunk_tier NOT NULL,
  tokens_prompt int NOT NULL DEFAULT 0,
  tokens_resposta int NOT NULL DEFAULT 0,
  custo_usd     numeric(10,6) NOT NULL DEFAULT 0,
  latencia_ms   int NOT NULL,
  recalls       int NOT NULL DEFAULT 0,
  respondido    boolean NOT NULL DEFAULT false,
  criado_em     timestamptz NOT NULL DEFAULT now()
);
