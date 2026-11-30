/**
 * Carga no Neon (Fase 2b): aplica o schema, grava documentos/trechos de forma
 * incremental (sha256 por seção) e calcula embeddings Gemini apenas para o que
 * é novo ou mudou. Idempotente — pode rodar em todo nightly.
 *
 * Env:
 *   DATABASE_URL_DIRECT  schema/DDL (recomendado pela Neon; pooler engole DDL)
 *   DATABASE_URL         fallback p/ escrita quando a direta não existe (avisa)
 *   GEMINI_API_KEY       embeddings (gemini-embedding-001, 768 dim)
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import pg from "pg";
import type { NormalizedDoc } from "../src/lib/normalize";
import { deleteStaleDocumentSections } from "../src/lib/stale-sections";
import { withTransaction } from "../src/lib/transaction";
import { updateChunkTierIfChanged } from "../src/lib/chunk-tier";
import { assertEmbeddingsComplete, type EmbeddingStopReason } from "../src/lib/embedding-progress";
import { validateEmbeddingBatch } from "../src/lib/embedding-validation";
import {
  CURRENT_EMBEDDING_FINGERPRINT,
  CURRENT_EMBEDDING_PROFILE,
  hasCompatibleEmbedding,
} from "../src/lib/embedding-profile";

const EMBED_MODEL = CURRENT_EMBEDDING_PROFILE.model;
const EMBED_DIM = CURRENT_EMBEDDING_PROFILE.dimensions;
const EMBED_BATCH = 20;
const EMBED_URL = `https://generativelanguage.googleapis.com/${CURRENT_EMBEDDING_PROFILE.apiVersion}/models/${EMBED_MODEL}:batchEmbedContents`;
// Budget p/ caber no timeout do Actions; o resto continua no proximo run
// (upsert sha256 torna a carga retomável).
const LOAD_MAX_MINUTES = Number(process.env.LOAD_MAX_MINUTES ?? 12);

// GitHub Actions entrega "" (string vazia) para secrets inexistentes: || e não ??.
const DIRECT = process.env.DATABASE_URL_DIRECT || "";
const POOLED = process.env.DATABASE_URL || "";
const API_KEY = process.env.GEMINI_API_KEY;
const DB_URL = DIRECT || POOLED;

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf-8").digest("hex");
}

async function connect(url: string): Promise<pg.Client> {
  const attempts: Array<pg.ClientConfig["ssl"]> = [
    { rejectUnauthorized: true },
    false, // fallback p/ cadeia de cert da Neon em alguns clientes Node
  ];
  let lastErr: unknown;
  for (const ssl of attempts) {
    const client = new pg.Client({ connectionString: url, ssl });
    try {
      await client.connect();
      return client;
    } catch (err) {
      lastErr = err;
      try {
        await client.end();
      } catch {
        /* já encerrado */
      }
    }
  }
  throw lastErr;
}

async function embedBatch(texts: string[], deadline: number): Promise<number[][]> {
  for (let attempt = 0; attempt < 6; attempt++) {
    if (Date.now() >= deadline) throw new Error("rate limit persistente (budget)");
    let res: Response;
    try {
      res = await fetch(EMBED_URL, {
        method: "POST",
        headers: { "x-goog-api-key": API_KEY!, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(45_000),
        body: JSON.stringify({
          requests: texts.map((t) => ({
            model: `models/${EMBED_MODEL}`,
            content: { parts: [{ text: t }] },
            taskType: CURRENT_EMBEDDING_PROFILE.taskType,
            outputDimensionality: EMBED_DIM,
          })),
        }),
      });
    } catch (err) {
      // rede instável/timeout: tenta de novo dentro do mesmo budget
      console.warn(`  fetch embeddings falhou (${(err as Error).name}), tentando...`);
      await new Promise((r) => setTimeout(r, 2 ** attempt * 1500));
      continue;
    }
    if (res.status === 429) {
      // Respeita Retry-After (header ou retryDelay no corpo); senão backoff próprio.
      let waitMs = 2 ** attempt * 5000;
      const ra = Number(res.headers.get("retry-after"));
      if (Number.isFinite(ra) && ra > 0) waitMs = ra * 1000;
      else {
        try {
          const body = await res.json() as { error?: { details?: { retryDelay?: string }[] } };
          const d = body.error?.details?.[0]?.retryDelay;
          const secs = d && parseFloat(d);
          if (secs && Number.isFinite(secs)) waitMs = secs * 1000;
        } catch { /* sem corpo JSON */ }
      }
      console.warn(`  rate limit, aguardando ${Math.round(waitMs / 1000)}s (tentativa ${attempt + 1})...`);
      await new Promise((r) => setTimeout(r, Math.min(waitMs, 120_000, Math.max(1000, deadline - Date.now()))));
      continue;
    }
    if (!res.ok) {
      throw new Error(`Gemini embeddings HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }
    const json: unknown = await res.json();
    if (json === null || typeof json !== "object" || !("embeddings" in json)) {
      throw new Error("Gemini devolveu resposta de embeddings em formato inválido");
    }
    const embeddings = (json as { embeddings?: unknown }).embeddings;
    return validateEmbeddingBatch(embeddings, texts.length, EMBED_DIM);
  }
  throw new Error("Gemini embeddings: rate limit persistente");
}

function toVectorSql(values: number[]): string {
  return `[${values.join(",")}]`;
}

async function main() {
  if (!/^(postgres|postgresql):\/\//i.test(DB_URL)) {
    throw new Error(
      "nenhuma DATABASE_URL válida — set DATABASE_URL (pooled) e/ou DATABASE_URL_DIRECT"
    );
  }
  if (!API_KEY) throw new Error("defina GEMINI_API_KEY");
  if (!DIRECT) {
    console.warn("AVISO: sem DATABASE_URL_DIRECT — usando pooled p/ DDL (pode falhar em migrations)");
  }

  const input = join(process.cwd(), "data", "raw", "documentos.jsonl");
  const docs: NormalizedDoc[] = readFileSync(input, "utf-8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as NormalizedDoc);
  console.log(`Carga: ${docs.length} documentos de ${input}`);

  const client = await connect(DB_URL);
  const started = Date.now();
  try {
    // 1. Schema (idempotente)
    const schema = readFileSync(join(process.cwd(), "db", "schema.sql"), "utf-8");
    await client.query(schema);
    console.log("schema: aplicado");

    // 2. Upsert atômico de cada documento e suas seções.
    let novos = 0,
      alterados = 0,
      iguais = 0,
      tiersAtualizados = 0,
      embeddingsReprocessados = 0,
      removidos = 0;
    const pendentes: { trechoId: string; texto: string }[] = [];

    for (const doc of docs) {
      // Contadores e embeddings pendentes só são publicados após COMMIT.
      const resultado = await withTransaction(client, async () => {
        let novosDocumento = 0,
          alteradosDocumento = 0,
          iguaisDocumento = 0,
          tiersAtualizadosDocumento = 0,
          embeddingsReprocessadosDocumento = 0;
        const pendentesDocumento: { trechoId: string; texto: string }[] = [];

        const docRes = await client.query(
          `INSERT INTO documentos (fonte, uri_oficial, titulo, publicado_em)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (uri_oficial) DO UPDATE
             SET titulo = EXCLUDED.titulo, fonte = EXCLUDED.fonte
           RETURNING id`,
          [doc.fonte, doc.uriOficial, doc.titulo, doc.publicadoEm ?? null]
        );
        const docId = docRes.rows[0].id as string;

        for (let ordinal = 0; ordinal < doc.secoes.length; ordinal++) {
          const sec = doc.secoes[ordinal];
          const hash = sha256(sec.texto);
          const existing = await client.query(
            `SELECT id, conteudo_hash, embedding, tier, embedding_model, embedding_fingerprint FROM trechos
             WHERE documento_id = $1 AND ordinal = $2`,
            [docId, ordinal]
          );
          if (existing.rows.length && existing.rows[0].conteudo_hash === hash) {
            const tierFoiAtualizado = await updateChunkTierIfChanged(
              client,
              existing.rows[0].id,
              existing.rows[0].tier,
              doc.tier
            );
            if (tierFoiAtualizado) tiersAtualizadosDocumento++;

            const embeddingAtual = {
              embedding: existing.rows[0].embedding as unknown | null,
              embeddingModel: (existing.rows[0].embedding_model as string | null) ?? null,
              embeddingFingerprint:
                (existing.rows[0].embedding_fingerprint as string | null) ?? null,
            };

            if (hasCompatibleEmbedding(embeddingAtual)) {
              iguaisDocumento++;
              continue;
            }

            if (embeddingAtual.embedding !== null && embeddingAtual.embedding !== undefined) {
              embeddingsReprocessadosDocumento++;
            }
            // Nunca mantém um vetor sem identidade compatível com a configuração atual.
            await client.query(
              `UPDATE trechos
               SET embedding = NULL, embedding_model = NULL, embedding_fingerprint = NULL
               WHERE id = $1`,
              [existing.rows[0].id]
            );
            pendentesDocumento.push({
              trechoId: existing.rows[0].id,
              texto: sec.texto,
            });
            continue;
          }
          const upsert = await client.query(
            `INSERT INTO trechos (documento_id, ordinal, texto, conteudo_hash, tier)
             VALUES ($1, $2, $3, $4, $5::chunk_tier)
             ON CONFLICT (documento_id, ordinal) DO UPDATE
               SET texto = EXCLUDED.texto, conteudo_hash = EXCLUDED.conteudo_hash,
                   tier = EXCLUDED.tier, embedding = NULL,
                   embedding_model = NULL, embedding_fingerprint = NULL
             RETURNING id`,
            [docId, ordinal, sec.texto, hash, doc.tier]
          );
          if (existing.rows.length) alteradosDocumento++;
          else novosDocumento++;
          pendentesDocumento.push({ trechoId: upsert.rows[0].id, texto: sec.texto });
        }

        // A limpeza também faz parte da transação do documento.
        const removidosDocumento = await deleteStaleDocumentSections(
          client,
          docId,
          doc.secoes.length
        );

        return {
          novos: novosDocumento,
          alterados: alteradosDocumento,
          iguais: iguaisDocumento,
          tiersAtualizados: tiersAtualizadosDocumento,
          embeddingsReprocessados: embeddingsReprocessadosDocumento,
          removidos: removidosDocumento,
          pendentes: pendentesDocumento,
        };
      });

      // Só contabiliza / agenda embeddings depois que a transação foi confirmada.
      novos += resultado.novos;
      alterados += resultado.alterados;
      iguais += resultado.iguais;
      tiersAtualizados += resultado.tiersAtualizados;
      embeddingsReprocessados += resultado.embeddingsReprocessados;
      removidos += resultado.removidos;
      pendentes.push(...resultado.pendentes);
    }
    console.log(`trechos: ${novos} novos, ${alterados} alterados, ${iguais} iguais, ${tiersAtualizados} tiers atualizados, ${embeddingsReprocessados} embeddings incompatíveis para reprocessar, ${removidos} obsoletos removidos`);


    // 3. Embeddings em lote só do que falta, até o budget de tempo.
    let done = 0;
    let stopReason: EmbeddingStopReason | undefined;
    const deadline = started + LOAD_MAX_MINUTES * 60_000;
    for (let i = 0; i < pendentes.length; i += EMBED_BATCH) {
      if (Date.now() > deadline) {
        console.warn(`\nbudget de ${LOAD_MAX_MINUTES}min esgotado — ${pendentes.length - done} embeddings continuam pendentes`);
        stopReason = "budget";
        break;
      }
      const batch = pendentes.slice(i, i + EMBED_BATCH);
      let vectors: number[][];
      try {
        vectors = await embedBatch(batch.map((b) => b.texto), deadline);
      } catch (err) {
        const message = (err as Error).message;
        if (/rate limit|budget/.test(message)) {
          stopReason = /budget/.test(message) ? "budget" : "rate_limit";
          console.warn(
            `\n${stopReason === "budget" ? "orçamento de tempo esgotado" : "rate limit ou tentativas temporárias esgotadas"}; ${pendentes.length - done} embeddings continuam pendentes`
          );
          break;
        }
        throw err;
      }
      // A resposta inteira já foi validada; grava o lote de forma atômica.
      await withTransaction(client, async () => {
        for (let j = 0; j < batch.length; j++) {
          await client.query(
            `UPDATE trechos
             SET embedding = $1::vector, embedding_model = $2, embedding_fingerprint = $3
             WHERE id = $4`,
            [
              toVectorSql(vectors[j]),
              EMBED_MODEL,
              CURRENT_EMBEDDING_FINGERPRINT,
              batch[j].trechoId,
            ]
          );
        }
      });
      done += batch.length;
      process.stdout.write(`\rembeddings: ${done}/${pendentes.length}`);
      await new Promise((r) => setTimeout(r, 400)); // respiro de cota free tier
    }
    console.log(`\nembeddings: ${done}/${pendentes.length} calculados${stopReason === "rate_limit" ? " (interrompido por rate limit)" : stopReason === "budget" ? " (interrompido por orçamento)" : ""}`);
    assertEmbeddingsComplete(pendentes.length, done, stopReason);

    const totals = await client.query(
      `SELECT count(*)::int AS trechos,
              count(*) FILTER (WHERE embedding IS NOT NULL)::int AS com_embedding
       FROM trechos`
    );
    console.log(
      `banco: ${totals.rows[0].trechos} trechos, ${totals.rows[0].com_embedding} com embedding | ${(Date.now() - started) / 1000}s`
    );
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("CARGA FALHOU:", err);
  process.exit(1);
});
