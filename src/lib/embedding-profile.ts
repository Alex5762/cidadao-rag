import { createHash } from "node:crypto";

export interface EmbeddingProfile {
  provider: string;
  apiVersion: string;
  model: string;
  dimensions: number;
  taskType: string;
}

export interface StoredEmbeddingIdentity {
  embedding: unknown | null;
  embeddingModel: string | null;
  embeddingFingerprint: string | null;
}

/**
 * Identifica todos os parâmetros que influenciam o vetor armazenado.
 * A ordem das propriedades é deliberada para produzir um fingerprint estável.
 */
export function fingerprintEmbeddingProfile(profile: EmbeddingProfile): string {
  const canonical = JSON.stringify({
    provider: profile.provider,
    apiVersion: profile.apiVersion,
    model: profile.model,
    dimensions: profile.dimensions,
    taskType: profile.taskType,
  });

  return createHash("sha256").update(canonical, "utf-8").digest("hex");
}

export const CURRENT_EMBEDDING_PROFILE: Readonly<EmbeddingProfile> = {
  provider: "google-gemini",
  apiVersion: "v1beta",
  model: "gemini-embedding-001",
  dimensions: 768,
  taskType: "RETRIEVAL_DOCUMENT",
};

export const CURRENT_EMBEDDING_FINGERPRINT = fingerprintEmbeddingProfile(
  CURRENT_EMBEDDING_PROFILE
);

/**
 * Um vetor só pode ser reutilizado quando existe e sua identidade coincide
 * integralmente com o perfil configurado para a carga atual.
 */
export function hasCompatibleEmbedding(
  stored: StoredEmbeddingIdentity,
  profile: EmbeddingProfile = CURRENT_EMBEDDING_PROFILE
): boolean {
  return (
    stored.embedding !== null &&
    stored.embedding !== undefined &&
    stored.embeddingModel === profile.model &&
    stored.embeddingFingerprint === fingerprintEmbeddingProfile(profile)
  );
}
