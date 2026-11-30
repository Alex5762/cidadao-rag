import { describe, expect, it } from "vitest";
import { parseLawHtml, stripHtml } from "./planalto";

// Amostra no estilo das páginas consolidadas do Planalto.
const SAMPLE = `
<html><head>
<meta name="description" content="Dispõe sobre os planos de benefícios da previdência social.">
<style>corpo { font-family: arial; }</style>
</head><body>
<p><font size="2"><b>LEI Nº 8.213, DE 24 DE JULHO DE 1991</b></font></p>
<p>Dispõe sobre os planos de benefícios da previdência social.</p>
<p><b>DO SALÁRIO-DE-BENEFÍCIO</b></p>
<p>TÍTULO III</p>
<p>CAPÍTULO I</p>
<p><b>Art. 39.</b> O valor mensal da aposentadoria por tempo de contribuição será...</p>
<p>I - 100% do salário-de-benefício, para a mulher com 30 anos de contribuição;</p>
<p>II - 90% do salário-de-benefício, para o homem com 35 anos de contribuição.</p>
<p><b>§ 1º</b> A aposentadoria por idade será de 70% do salário-de-benefício.</p>
<p><b>Art. 40.</b> Aposentadoria por invalidez corresponde a 100% do salário-de-benefício.</p>
<p>Art. 71. O registro do contrato de trabalho será feito na carteira.</p>
<p><b>PRESIDENTE DA REPÚBLICA</b></p>
</body></html>`;

describe("stripHtml", () => {
  it("remove tags e junta entidades", () => {
    const out = stripHtml("<p>Ol&aacute; <b>mundo</b></p>");
    expect(out).toBe("Olá mundo");
  });

  it("descarta CSS embutido", () => {
    const out = stripHtml("<style>x{}</style><p>texto</p>");
    expect(out).not.toContain("x{}");
    expect(out).toContain("texto");
  });
});

describe("parseLawHtml", () => {
  const parsed = parseLawHtml(SAMPLE);

  it("extrais a ementa pela meta description", () => {
    expect(parsed.ementa).toBe(
      "Dispõe sobre os planos de benefícios da previdência social."
    );
  });

  it("localiza os artigos no formato Art. N", () => {
    const rotulos = parsed.artigos.map((a) => a.rotulo);
    expect(rotulos).toEqual(["Art. 39", "Art. 40", "Art. 71"]);
  });

  it("carrega incisos e parágrafos dentro do artigo", () => {
    const art39 = parsed.artigos.find((a) => a.rotulo === "Art. 39");
    expect(art39?.texto).toContain("100% do salário-de-benefício");
    expect(art39?.texto).toContain("§ 1º");
    // não pode vazar o artigo seguinte
    expect(art39?.texto).not.toContain("invalidez");
  });

  it("registra o epígrafe do título/capítulo corrente", () => {
    const art39 = parsed.artigos.find((a) => a.rotulo === "Art. 39");
    expect(art39?.epigrafe).toBe("CAPÍTULO I");
  });

  it("assinatura não encerra nem cria artigo (páginas consolidadas)", () => {
    const assinatura = `${SAMPLE}\n<p>Art. 4º Link de rodapé</p>`;
    const p = parseLawHtml(assinatura);
    // Art. 4 (novo rótulo vindo de rodapé) pode entrar, mas 39/40/71 preservam
    // a versão mais longa; nenhum artigo perde texto por causa da assinatura.
    const art39 = p.artigos.find((a) => a.rotulo === "Art. 39");
    expect(art39?.texto).toContain("aposentadoria por tempo de contribuição");
    expect(p.artigos.filter((a) => a.rotulo === "Art. 39")).toHaveLength(1);
  });
});
