import { describe, expect, it } from "vitest";
import {
  buildTsQuery,
  lexicalSearchSql,
  vectorSearchSql,
  mrr,
  recallAtK,
  tierLeaks,
} from "./retrieval";

describe("buildTsQuery", () => {
  it("monta OR de tokens relevantes sem stopwords", () => {
    const q = buildTsQuery("Quantos dias dura a licença maternidade?");
    expect(q).toContain("'licenca'");
    expect(q).toContain("'maternidade'");
    expect(q).toContain("'dias'");
    expect(q).not.toContain("quantos");
    expect(q.split(" | ").length).toBeLessThanOrEqual(4);
  });

  it("normalizeia acentos (busca casa com texto sem acento)", () => {
    const q = buildTsQuery("como funciona o teletrabalho?");
    expect(q).toContain("'teletrabalho'");
    expect(q).toContain("'funciona'");
  });

  it("nunca devolve tsquery vazia", () => {
    expect(buildTsQuery("a e o de")).toBe("''");
  });

  it("elimina tokens duplicados", () => {
    const q = buildTsQuery("FGTS fgts fgts rescisão rescisão");
    const partes = q.split(" | ");
    expect(new Set(partes).size).toBe(partes.length);
  });
});

describe("lexicalSearchSql", () => {
  it("deriva apenas o tier público para visitante", () => {
    const sql = lexicalSearchSql("visitante");
    expect(sql).toContain("tier::text IN ('visitante')");
    expect(sql).toContain("ts_rank");
  });

  it("inclui tiers públicos e de assinante para assinante", () => {
    const sql = lexicalSearchSql("assinante");
    expect(sql).toContain("tier::text IN ('visitante', 'assinante')");
  });

  it("inclui todos os tiers conhecidos para admin", () => {
    const sql = lexicalSearchSql("admin");
    expect(sql).toContain("tier::text IN ('visitante', 'assinante', 'admin')");
  });

  it("rejeita papel inválido antes de montar SQL", () => {
    expect(() => lexicalSearchSql("visitante' OR 1=1 --")).toThrow();
  });

  it.each([
    "constructor",
    "toString",
    "valueOf",
    "__proto__",
    "hasOwnProperty",
    "isPrototypeOf",
  ])("rejeita chave herdada %s antes de montar SQL", (role) => {
    expect(() => lexicalSearchSql(role)).toThrow("tier desconhecido");
  });
});

describe("vectorSearchSql", () => {
  it("deriva os tiers permitidos a partir do papel", () => {
    const sql = vectorSearchSql("assinante");
    expect(sql).toContain("tier::text IN ('visitante', 'assinante')");
    expect(sql).toContain("embedding <=> $1::vector");
  });

  it("rejeita papel inválido antes de montar SQL", () => {
    expect(() => vectorSearchSql("superadmin")).toThrow("tier desconhecido");
  });
});

describe("métricas", () => {
  const results = [
    { pergunta: "a", rank: 1 },
    { pergunta: "b", rank: 3 },
    { pergunta: "c", rank: 0 },
  ];

  it("recallAtK = fração de perguntas com hit", () => {
    expect(recallAtK(results)).toBeCloseTo(2 / 3);
  });

  it("mrr = média dos inversos do primeiro hit", () => {
    expect(mrr(results)).toBeCloseTo((1 + 1 / 3 + 0) / 3);
  });

  it("casos vazios não dividem por zero", () => {
    expect(recallAtK([])).toBe(0);
    expect(mrr([])).toBe(0);
  });
});

describe("tierLeaks", () => {
  it("detecta documento acima do papel no resultado", () => {
    expect(
      tierLeaks([{ tier: "visitante" }, { tier: "assinante" }], "visitante"),
    ).toBe(1);
    expect(tierLeaks([{ tier: "assinante" }], "assinante")).toBe(0);
  });

  it.each([
    "constructor",
    "toString",
    "valueOf",
    "__proto__",
    "hasOwnProperty",
    "isPrototypeOf",
  ])("rejeita papel herdado %s ao contar vazamentos", (role) => {
    expect(() => tierLeaks([], role)).toThrow("tier desconhecido");
  });

  it("rejeita tier herdado vindo de um resultado", () => {
    expect(() => tierLeaks([{ tier: "toString" }], "admin")).toThrow(
      "tier desconhecido",
    );
  });
});
