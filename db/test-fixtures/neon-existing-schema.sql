-- Synthetic legacy schema matching the catalog shape observed in Neon audit run #4.
-- No application rows, credentials, or production data are included.
-- Deliberately omits trechos.embedding_model and trechos.embedding_fingerprint.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TYPE chunk_tier AS ENUM ('visitante', 'assinante', 'admin');

CREATE TABLE documentos (
  id bigserial PRIMARY KEY,
  fonte text NOT NULL,
  uri_oficial text NOT NULL UNIQUE,
  titulo text NOT NULL,
  publicado_em date,
  coletado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE trechos (
  id bigserial PRIMARY KEY,
  documento_id bigint NOT NULL REFERENCES documentos(id) ON DELETE CASCADE,
  ordinal int NOT NULL,
  texto text NOT NULL,
  conteudo_hash text NOT NULL,
  tier chunk_tier NOT NULL DEFAULT 'visitante',
  tsv tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('portuguese', texto), 'A')
  ) STORED,
  embedding vector(768),
  UNIQUE (documento_id, ordinal)
);

CREATE INDEX trechos_tsv_idx ON trechos USING gin (tsv);
CREATE INDEX trechos_hnsw_idx ON trechos USING hnsw (embedding vector_cosine_ops);
CREATE INDEX trechos_tier_idx ON trechos (tier);

CREATE TABLE eval_golden (
  id bigserial PRIMARY KEY,
  pergunta text NOT NULL,
  esperado_trechos bigint[] NOT NULL,
  tier_do_usuario chunk_tier NOT NULL DEFAULT 'visitante',
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE query_log (
  id bigserial PRIMARY KEY,
  usuario_hash text,
  papel chunk_tier NOT NULL,
  tokens_prompt int NOT NULL DEFAULT 0,
  tokens_resposta int NOT NULL DEFAULT 0,
  custo_usd numeric(10,6) NOT NULL DEFAULT 0,
  latencia_ms int NOT NULL,
  recalls int NOT NULL DEFAULT 0,
  respondido boolean NOT NULL DEFAULT false,
  criado_em timestamptz NOT NULL DEFAULT now()
);
