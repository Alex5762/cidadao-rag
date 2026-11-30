/**
 * Ingestão Fase 2 — fontes públicas BR → documentos JSONL prontos p/ chunking.
 *
 * Uso:
 *   npm run ingest              # corpus padrão em data/raw/documentos.jsonl
 *   npm run ingest -- --itens=20
 *
 * Fontes (todas oficiais, sem chave):
 *   - Planalto: leis consolidadas (CLT, 8.213, CDC, LGPD, Maria da Penha, ECA)
 *   - Câmara dados abertos: proposições recentes (tier assinante — em tramitação)
 *   - IBGE servicodados v3: série IPCA15 (agregado 7062)
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseLawHtml, stripHtml } from "../src/lib/planalto";
import { buildIbgeDocs, type IbgeSerieRow } from "../src/lib/ibge";
import type { NormalizedDoc } from "../src/lib/normalize";

const UA = { "User-Agent": "cidadao-rag/0.1 (projeto educacional; github.com/Alex5762/cidadao-rag)" };

const LEIS_PLANALTO: { slug: string; titulo: string; uri: string }[] = [
  { slug: "del5452", titulo: "CLT — Decreto-Lei nº 5.452/1943", uri: "https://www4.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm" },
  { slug: "l8213cons", titulo: "Lei nº 8.213/1991 — Plano de Benefícios da Previdência Social", uri: "https://www4.planalto.gov.br/ccivil_03/leis/l8213cons.htm" },
  { slug: "l8078compilado", titulo: "Lei nº 8.078/1990 — Código de Defesa do Consumidor", uri: "https://www.planalto.gov.br/ccivil_03/Leis/L8078compilado.htm" },
  { slug: "l13709", titulo: "Lei nº 13.709/2018 — LGPD", uri: "https://www4.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm" },
  { slug: "l11340", titulo: "Lei nº 11.340/2006 — Maria da Penha", uri: "https://www.planalto.gov.br/ccivil_03/_ato2004-2006/2006/lei/l11340.htm" },
  { slug: "l8069", titulo: "Lei nº 8.069/1990 — Estatuto da Criança e do Adolescente", uri: "https://www4.planalto.gov.br/ccivil_03/leis/l8069.htm" },
];

const CAMARA_URI = "https://dadosabertos.camara.leg.br/api/v2/proposicoes";
const IBGE_BASE = "https://servicodados.ibge.gov.br/api/v3/agregados";
const IBGE_AGGREGADO = 7062; // IPCA15
const IBGE_VARIAVEIS = [355, 1120]; // variação mensal; acumulado 12 meses
const IBGE_VARIAVEL_NOMES: Record<number, string> = {
  355: "IPCA15 - Variação mensal",
  1120: "IPCA15 - Variação acumulada em 12 meses",
};

async function fetchWithRetry(url: string, attempts = 3): Promise<Response> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      // timeout por requisição: socket travado não pode virar buraco de 300s
      const res = await fetch(url, {
        headers: UA,
        redirect: "follow",
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) return res;
      lastErr = new Error(`${res.status} em ${url}`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 600 * 2 ** i)); // backoff exponencial
  }
  throw lastErr;
}

/** Planalto serve windows-1252; snapshots Wayback podem ser UTF-16. */
async function decodeHtmlResponse(res: Response): Promise<string> {
  const buf = await res.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 3));
  if (head[0] === 0xff && head[1] === 0xfe) return new TextDecoder("utf-16le").decode(buf);
  if (head[0] === 0xfe && head[1] === 0xff) return new TextDecoder("utf-16be").decode(buf);
  // UTF-8 estrito primeiro: se algum byte é inválido (típico de cp1252 com
  // acentos), re-decode como windows-1252 em vez de corromper com U+FFFD.
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

/**
 * HTML da lei com escada de resiliência (ADR-0001):
 * snapshot local > Planalto direto > snapshot recente no Wayback Machine.
 * O Planalto serve a home (geo-block) para IPs de datacenter e a rede local
 * reseta TLS — o Wayback resolve os dois casos sem intervention manual.
 */
async function fetchLawHtml(lei: { slug: string; uri: string }): Promise<{ html: string; via: string }> {
  const snapshot = join(process.cwd(), "data", "fixtures", "leis", `${lei.slug}.htm`);
  try {
    return { html: readFileSync(snapshot, "utf-8"), via: "snapshot local" };
  } catch {
    /* sem fixture local */
  }

  let directHtml = "";
  try {
    const direct = await fetchWithRetry(lei.uri);
    directHtml = await decodeHtmlResponse(direct);
  } catch {
    // rede local reseta TLS do Planalto — cai no Wayback sem drama
    directHtml = "";
  }
  const looksHome = /P[áa]gina Inicial\s*[—-]\s*Planalto/i.test(directHtml) ||
    (directHtml.length > 150_000 && /Ir para o\s*Cont[eé]udo/i.test(directHtml) && !/Art\.\s*\d+/i.test(directHtml));
  if (directHtml && !looksHome) return { html: directHtml, via: "planalto direto" };

  // Wayback: pergunta o snapshot mais recente e força o original sem toolbar (id_).
  let closest: { timestamp?: string; url?: string } | undefined;
  try {
    const api = await fetchWithRetry(
      `https://archive.org/wayback/available?url=${encodeURIComponent(lei.uri)}`
    );
    const avail = (await api.json()) as {
      archived_snapshots?: { closest?: { timestamp?: string; url?: string } };
    };
    closest = avail.archived_snapshots?.closest;
  } catch {
    closest = undefined;
  }
  if (!closest?.timestamp || !closest.url) {
    console.warn(" (home em vez da lei; sem snapshot no Wayback)");
    return { html: directHtml, via: "planalto bloqueado" };
  }
  const wbUrl = closest.url.replace(
    `/web/${closest.timestamp}/`,
    `/web/${closest.timestamp}id_/`
  );
  const res = await fetchWithRetry(wbUrl);
  return { html: await decodeHtmlResponse(res), via: `wayback ${closest.timestamp}` };
}

async function ingestLeis(): Promise<NormalizedDoc[]> {
  const docs: NormalizedDoc[] = [];
  let algumComArtigos = false;
  for (const lei of LEIS_PLANALTO) {
    process.stdout.write(`  planalto: ${lei.titulo.slice(0, 48)}...`);
    const { html, via } = await fetchLawHtml(lei);
    const parsed = parseLawHtml(html);
    if (parsed.artigos.length < 5) {
      const plain = stripHtml(html);
      console.warn(
        ` ATENÇÃO: ${parsed.artigos.length} artigos | ${html.length}B | ` +
          `inicio=${JSON.stringify(plain.slice(0, 140))}`
      );
    } else {
      algumComArtigos = true;
      console.log(` ${parsed.artigos.length} artigos (${via})`);
    }
    if (parsed.artigos.length === 0) continue; // não poluir corpus com página vazia
    docs.push({
      fonte: "planalto_lei",
      uriOficial: lei.uri,
      titulo: lei.titulo,
      tier: "visitante",
      secoes: parsed.artigos.map((a) => ({
        rotulo: `${a.rotulo}${a.epigrafe ? ` (${a.epigrafe})` : ""}`,
        texto: `${lei.titulo} — ${a.rotulo}. ${a.texto}`,
      })),
    });
  }
  if (!algumComArtigos) {
    throw new Error(
      "planalto: nenhuma lei produziu artigos (anti-bot no runner? layout mudou? use data/fixtures/leis/)"
    );
  }
  return docs;
}

interface CamaraProposta {
  id: number;
  uri: string;
  siglaTipo: string;
  numero: number;
  ano: number;
  ementa?: string;
}

async function ingestCamara(itens: number): Promise<NormalizedDoc[]> {
  process.stdout.write(`  camara: ultimas ${itens} proposicoes...`);
  const res = await fetchWithRetry(`${CAMARA_URI}?itens=${itens}`);
  const json = (await res.json()) as { dados: CamaraProposta[] };
  const docs = json.dados
    .filter((p) => Boolean(p.ementa))
    .map((p) => ({
      fonte: "camara_proposicao" as const,
      uriOficial: p.uri,
      titulo: `${p.siglaTipo} ${p.numero}/${p.ano}`,
      tier: "assinante" as const, // em tramitação: sinal ruidoso, demo de fronteira
      secoes: [{ rotulo: "Ementa", texto: `${p.siglaTipo} ${p.numero}/${p.ano}: ${p.ementa}` }],
    }));
  console.log(` ${docs.length} com ementa`);
  return docs;
}

interface IbgeApiRow {
  localidade: string;
  variavel: string;
  unidade: string;
  periodo: string;
  valor: string;
  "classificacao": { id: string; nome: string };
}

async function latestPeriodo(): Promise<string> {
  const res = await fetchWithRetry(`${IBGE_BASE}/${IBGE_AGGREGADO}/periodos`);
  const periodos = (await res.json()) as { id: string }[];
  return periodos[periodos.length - 1].id;
}

async function ingestIbge(): Promise<NormalizedDoc[]> {
  const periodo = await latestPeriodo();
  process.stdout.write(`  ibge: agregado ${IBGE_AGGREGADO} periodo ${periodo}...`);
  const rows: IbgeSerieRow[] = [];
  for (const variavelId of IBGE_VARIAVEIS) {
    const url =
      `${IBGE_BASE}/${IBGE_AGGREGADO}/periodos/${periodo}/variaveis/${variavelId}` +
      `?regiao=N1@1&classificacao_n10[0]=1`;
    const res = await fetchWithRetry(url);
    const data = (await res.json()) as IbgeApiRow[];
    for (const r of data) {
      rows.push({
        categoria: r.classificacao?.nome ?? "Geral",
        localidade: r.localidade,
        variavel: r.variavel || IBGE_VARIAVEL_NOMES[variavelId],
        unidade: r.unidade,
        periodo: r.periodo,
        valor: r.valor,
      });
    }
  }
  const docs = buildIbgeDocs(
    {
      id: IBGE_AGGREGADO,
      nome: "IPCA15",
      pesquisa: "IPCA15",
      assunto: "Índices de preços",
      url: `https://sidra.ibge.gov.br/tabela/${IBGE_AGGREGADO}`,
    },
    rows
  );
  console.log(` ${docs.length} docs, ${rows.length} linhas`);
  return docs;
}

async function main() {
  const args = process.argv.slice(2);
  const itens = Number(args.find((a) => a.startsWith("--itens="))?.split("=")[1] ?? 50);
  const fontes = (args.find((a) => a.startsWith("--fontes="))?.split("=")[1] ??
    "planalto,camara,ibge").split(",");
  const outDir = join(process.cwd(), "data", "raw");
  mkdirSync(outDir, { recursive: true });

  console.log(`Ingestão cidadao-rag (fontes: ${fontes.join(", ")})`);
  const docs: NormalizedDoc[] = [];
  const falhas: string[] = [];

  // Resiliência por fonte: uma fonte fora do ar não derruba a ingestão.
  const run = async (nome: string, fn: () => Promise<NormalizedDoc[]>) => {
    if (!fontes.includes(nome)) return;
    try {
      docs.push(...(await fn()));
    } catch (err) {
      falhas.push(nome);
      console.warn(
        `  FALHA ${nome}: ${(err as Error).message.slice(0, 120)} — seguindo`
      );
    }
  };

  await run("planalto", ingestLeis);
  await run("camara", () => ingestCamara(itens));
  await run("ibge", ingestIbge);

  if (docs.length === 0) throw new Error("nenhuma fonte produziu docs");
  const out = join(outDir, "documentos.jsonl");
  writeFileSync(out, docs.map((d) => JSON.stringify(d)).join("\n") + "\n", "utf-8");

  const secoes = docs.reduce((acc, d) => acc + d.secoes.length, 0);
  const porFonte = docs.reduce<Record<string, number>>((acc, d) => {
    acc[d.fonte] = (acc[d.fonte] ?? 0) + 1;
    return acc;
  }, {});
  const porTier = docs.reduce<Record<string, number>>((acc, d) => {
    acc[d.tier] = (acc[d.tier] ?? 0) + 1;
    return acc;
  }, {});
  console.log(
    `\nOK: ${docs.length} docs / ${secoes} seções -> ${out} (${len(docs)} KB)` +
      ` | fontes: ${JSON.stringify(porFonte)} | tiers: ${JSON.stringify(porTier)}`
  );
  if (falhas.length) {
    console.log(`fontes com falha: ${falhas.join(", ")}`);
    process.exitCode = 2; // pipeline completo vs parcial — visível no CI
  }
}

function len(docs: NormalizedDoc[]): number {
  return Math.round(JSON.stringify(docs).length / 1024);
}

main().catch((err) => {
  console.error("INGESTÃO FALHOU:", err);
  process.exit(1);
});
