/**
 * Avaliação de recuperação lexical (BM25) contra o Neon — sem chave de LLM,
 * determinística, própria para o CI de PR (gate de recall).
 *
 * Env: DATABASE_URL (pooled) | args: --min-recall=0.5 --top-k=8
 * Exit: 0 ok · 1 abaixo do gate ou leak de tier · 2 erro de infraestrutura
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { createSecurePostgresClient } from "../src/lib/secure-postgres";
import {
  buildTsQuery,
  lexicalSearchSql,
  mrr,
  recallAtK,
  tierLeaks,
} from "../src/lib/retrieval";

interface GoldenCase {
  pergunta: string;
  uri: string;
  espera_conter: string;
  papel: string;
}

async function connect() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL ausente — gate de recall precisa do banco.");
    process.exit(2);
  }
  const client = createSecurePostgresClient(url);
  try {
    await client.connect();
    return client;
  } catch (error) {
    try {
      await client.end();
    } catch {
      /* conexão já encerrada ou não estabelecida */
    }
    console.error("sem conexão segura com o Neon:", error);
    process.exit(2);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const minRecall = Number(argOf(args, "--min-recall") ?? 0.5);
  const topK = Number(argOf(args, "--top-k") ?? 8);
  const file = argOf(args, "--golden") ?? "eval/golden.jsonl";
  const cases = readFileSync(join(process.cwd(), file), "utf-8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as GoldenCase);

  const tiersPapel: Record<string, string[]> = {
    visitante: ["visitante"],
    assinante: ["visitante", "assinante"],
    admin: ["visitante", "assinante", "admin"],
  };

  const client = await connect();
  const rowsOut: string[] = [];
  const results: { pergunta: string; rank: number }[] = [];
  let leaksTotal = 0;

  for (const c of cases) {
    const sql = lexicalSearchSql(tiersPapel[c.papel] ?? ["visitante"]);
    const res = await client.query(sql, [buildTsQuery(c.pergunta), topK]);
    let rank = 0;
    for (let i = 0; i < res.rows.length; i++) {
      const row = res.rows[i] as { uri_oficial: string; texto: string };
      if (likeSql(row.uri_oficial, c.uri) && (c.espera_conter === "" || row.texto.includes(c.espera_conter))) {
        rank = i + 1;
        break;
      }
    }
    leaksTotal += tierLeaks(res.rows as { tier: string }[], c.papel);
    results.push({ pergunta: c.pergunta, rank });
    rowsOut.push(
      `${rank > 0 ? "hit " : "MISS"} r${rank || "-"} [${c.papel}] ${c.pergunta.slice(0, 64)}`
    );
  }
  await client.end();

  console.log(rowsOut.join("\n"));
  const recall = recallAtK(results);
  console.log(
    `\nrecall@${topK} = ${(recall * 100).toFixed(1)}%  |  MRR = ${mrr(results).toFixed(3)}  |  leaks de tier = ${leaksTotal}  |  casos = ${cases.length}`
  );
  if (leaksTotal > 0) {
    console.error("FALHA: fronteira de RBAC vazou tier acima do papel");
    process.exit(1);
  }
  if (recall < minRecall) {
    console.error(`FALHA: recall ${(recall * 100).toFixed(1)}% < gate ${(minRecall * 100).toFixed(1)}%`);
    process.exit(1);
  }
  console.log(`OK: gate de recall ${(minRecall * 100).toFixed(0)}% atendido`);
}

function argOf(args: string[], name: string): string | undefined {
  const a = args.find((x) => x.startsWith(name + "="));
  return a?.split("=")[1];
}

function likeSql(value: string, pattern: string): boolean {
  if (!pattern.includes("%")) return value === pattern;
  const re = new RegExp(
    "^" +
      pattern
        .split("%")
        .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join(".*") +
      "$",
    "i"
  );
  return re.test(value);
}

main().catch((err) => {
  console.error("EVAL FALHOU:", err);
  process.exit(2);
});
