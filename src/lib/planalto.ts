/**
 * Parser das leis consolidadas do Planalto (HTML → seções por artigo).
 *
 * Entrada: HTML cru da página (ex. planalto.gov.br/ccivil_03/leis/8213.htm).
 * Saída: ementa + lista de artigos, cada um carregando seu epígrafe
 * (TÍTULO/CAPÍTULO/SEÇÃO mais recente) para contexto da citação.
 *
 * Sem DOM parser de propósito: o HTML do Planalto é simples e flat; regex
 * sobre o texto limpo é determinística e testável.
 */

export interface ParsedArticle {
  rotulo: string; // "Art. 39"
  epigrafe: string; // "TÍTULO III — CAPÍTULO I" (pode ser vazio)
  texto: string; // artigo + incisos + parágrafos até o próximo Art.
}

export interface ParsedLaw {
  ementa: string;
  artigos: ParsedArticle[];
}

const HTML_ENTITIES: Record<string, string> = {
  "&nbsp;": " ",
  "&aacute;": "á",
  "&Aacute;": "Á",
  "&eacute;": "é",
  "&Eacute;": "É",
  "&iacute;": "í",
  "&oacute;": "ó",
  "&Oacute;": "Ó",
  "&uacute;": "ú",
  "&atilde;": "ã",
  "&otilde;": "õ",
  "&ccedil;": "ç",
  "&Ccedil;": "Ç",
  "&ordm;": "º",
  "&ordf;": "ª",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
};

export function stripHtml(html: string): string {
  let text = html
    .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h\d|li|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  text = text.replace(/&[a-zA-Z#0-4]+;/g, (entity) => {
    if (entity in HTML_ENTITIES) return HTML_ENTITIES[entity];
    const numeric = /^&#(\d+);$/u.exec(entity);
    if (numeric) return String.fromCodePoint(Number(numeric[1]));
    return entity;
  });
  return text
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const ARTICLE_START = /^\s*Art(?:\.|igo)?\s+(\d+[\d.ºo]*)\s*[-–—]?\s*/;
const EPIGRAPH = /^\s*(T[ÍI]TULO|CAP[ÍI]TULO|SE[ÇC][ÃA]O|CAP[ÍI]TULA)\b/i;
const HEADING_STOP =
  /^\s*(PRESIDENTE DA REP[ÚU]BLICA|Art\.?\s*\d+\s*[ºo°]?\s*[:.,]|ANEXO|V[ÍI]GENCIA)/i;

function findEmenta(rawHtml: string, plain: string): string {
  // Ementa típica: "Altera a Consolidação..." logo após o cabeçalho da lei.
  const meta = /<meta\s+name=["']description["']\s+content=["']([^"']+)["']/i.exec(
    rawHtml
  );
  if (meta) return meta[1].trim();
  const lines = plain.split("\n").filter((l) => l.trim().length > 0);
  const idx = lines.findIndex((l) => /presid[êe]ncia da rep[úu]blica/i.test(l));
  if (idx >= 0 && lines[idx + 1]) return lines[idx + 1].trim();
  return "";
}

export function parseLawHtml(rawHtml: string): ParsedLaw {
  const plain = stripHtml(rawHtml);
  // Começa a ler de trás do cabeçalho; antes disso há CSS/erros de página.
  const bodyMatch = /DO CONGRESSO NACIONAL|DECRETO-LEI|LEI\s+N.{0,4}\n/i.exec(plain);
  const body = bodyMatch ? plain.slice(bodyMatch.index) : plain;

  const ementa = findEmenta(rawHtml, body);
  const artigos: ParsedArticle[] = [];
  let epigrafe = "";
  let current: { rotulo: string; parts: string[] } | null = null;

  for (const rawLine of body.split("\n")) {
    const line = rawLine.trim();
    if (line === "") continue;

    if (EPIGRAPH.test(line) && line.length < 160) {
      if (current) {
        artigos.push({
          rotulo: current.rotulo,
          epigrafe,
          texto: current.parts.join("\n"),
        });
        current = null;
      }
      epigrafe = line;
      continue;
    }

    const article = ARTICLE_START.exec(line);
    if (article) {
      if (current) {
        artigos.push({
          rotulo: current.rotulo,
          epigrafe,
          texto: current.parts.join("\n"),
        });
      }
      current = {
        rotulo: `Art. ${article[1].replace(/[ºo°]/gi, "").replace(/\.$/, "")}`,
        parts: [line.replace(ARTICLE_START, "")],
      };
      continue;
    }

    if (HEADING_STOP.test(line) && !/^\s*(§|\d)/.test(line)) {
      // Fim do texto legal (disposições transitórias seguem; assinatura não).
      if (/^PRESIDENTE DA REP/i.test(line)) break;
    }

    if (current) current.parts.push(line);
  }

  if (current) {
    artigos.push({
      rotulo: current.rotulo,
      epigrafe,
      texto: current.parts.join("\n"),
    });
  }

  return { ementa, artigos };
}
