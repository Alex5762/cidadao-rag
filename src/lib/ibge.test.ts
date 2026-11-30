import { describe, expect, it } from "vitest";
import { buildIbgeDocs, formatPeriodo } from "./ibge";

const meta = {
  id: 7062,
  nome: "IPCA15",
  pesquisa: "IPCA15",
  assunto: "Índices de preços",
  apiUrl: "https://servicodados.ibge.gov.br/api/v3/agregados",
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
      variavelId: 355,
      categoria: "Índice geral",
      localidade: "Brasil",
      variavel: "IPCA15 - Variação mensal",
      unidade: "%",
      periodo: "Mês 202607",
      valor: "0,22",
    },
    {
      variavelId: 355,
      categoria: "Alimentação e bebidas",
      localidade: "Brasil",
      variavel: "IPCA15 - Variação mensal",
      unidade: "%",
      periodo: "Mês 202607",
      valor: "0,51",
    },
    {
      variavelId: 1120,
      categoria: "Índice geral",
      localidade: "Brasil",
      variavel: "IPCA15 - Variação acumulada em 12 meses",
      unidade: "%",
      periodo: "Mês 202607",
      valor: "4,10",
    },
  ];

  it("agrupa por identificador da variável e período", () => {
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

  it("gera uma URI oficial distinta para cada variável e período", () => {
    const docs = buildIbgeDocs(meta, rows);
    const mensal = docs.find((d) => d.titulo.includes("Variação mensal"));
    const acumulado = docs.find((d) => d.titulo.includes("Variação acumulada"));

    expect(mensal?.uriOficial).toContain("/7062/periodos/202607/variaveis/355?");
    expect(acumulado?.uriOficial).toContain("/7062/periodos/202607/variaveis/1120?");
    expect(mensal?.uriOficial).not.toBe(acumulado?.uriOficial);
    expect(mensal?.uriOficial).toContain("regiao=N1%401");
    expect(mensal?.uriOficial).toContain("classificacao_n10%5B0%5D=1");
  });

  it("não mescla identificadores diferentes mesmo com o mesmo nome de variável", () => {
    const sameName = [
      { ...rows[0], variavel: "Indicador" },
      { ...rows[0], variavelId: 1120, variavel: "Indicador" },
    ];
    const docs = buildIbgeDocs(meta, sameName);

    expect(docs).toHaveLength(2);
    expect(new Set(docs.map((doc) => doc.uriOficial)).size).toBe(2);
  });

  it("usa tier informado", () => {
    const docs = buildIbgeDocs(meta, rows, "assinante");
    expect(docs.every((d) => d.tier === "assinante")).toBe(true);
  });

  it("ignora grupos vazios", () => {
    expect(buildIbgeDocs(meta, [])).toEqual([]);
  });
});
