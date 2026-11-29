import { describe, expect, it } from "vitest";
import { buildIbgeDocs, formatPeriodo } from "./ibge";

const meta = {
  id: 7062,
  nome: "IPCA15",
  pesquisa: "IPCA15",
  assunto: "Índices de preços",
  url: "https://sidra.ibge.gov.br/tabela/7062",
};

describe("formatPeriodo", () => {
  it("converte mês para abreviatura/ano", () => {
    expect(formatPeriodo("Mês 202607")).toBe("jul/2026");
  });

  it("simplifica ano", () => {
    expect(formatPeriodo("Ano 2026")).toBe("2026");
  });
});

describe("buildIbgeDocs", () => {
  const rows = [
    {
      categoria: "Índice geral",
      localidade: "Brasil",
      variavel: "IPCA15 - Variação mensal",
      unidade: "%",
      periodo: "Mês 202607",
      valor: "0,22",
    },
    {
      categoria: "Alimentação e bebidas",
      localidade: "Brasil",
      variavel: "IPCA15 - Variação mensal",
      unidade: "%",
      periodo: "Mês 202607",
      valor: "0,51",
    },
    {
      categoria: "Índice geral",
      localidade: "Brasil",
      variavel: "IPCA15 - Variação acumulada em 12 meses",
      unidade: "%",
      periodo: "Mês 202607",
      valor: "4,10",
    },
  ];

  it("agrupa por variável e período", () => {
    const docs = buildIbgeDocs(meta, rows);
    expect(docs).toHaveLength(2);
    const mensal = docs.find((d) => d.titulo.includes("Variação mensal"));
    expect(mensal?.secoes).toHaveLength(2);
  });

  it("monta texto citável com valor, unidade e localidade", () => {
    const docs = buildIbgeDocs(meta, rows);
    const mensal = docs.find((d) => d.titulo.includes("Variação mensal"));
    const alimentacao = mensal?.secoes.find((s) =>
      s.rotulo.includes("Alimentação")
    );
    expect(alimentacao?.texto).toBe(
      "IPCA15 - Variação mensal em jul/2026 (Brasil, Alimentação e bebidas): 0,51 %"
    );
  });

  it("usa tier informado", () => {
    const docs = buildIbgeDocs(meta, rows, "assinante");
    expect(docs.every((d) => d.tier === "assinante")).toBe(true);
  });

  it("ignora grupos vazios", () => {
    expect(buildIbgeDocs(meta, [])).toEqual([]);
  });
});
