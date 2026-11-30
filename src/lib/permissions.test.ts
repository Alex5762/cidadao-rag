import { describe, expect, it } from "vitest";
import {
  buildVisibilityClause,
  canView,
  filterVisible,
  tierRank,
  visibleTiersForRole,
} from "./permissions";

describe("tierRank", () => {
  it("ordena visitante < assinante < admin", () => {
    expect(tierRank("visitante")).toBeLessThan(tierRank("assinante"));
    expect(tierRank("assinante")).toBeLessThan(tierRank("admin"));
  });

  it("rejeita tier desconhecido (fail-closed)", () => {
    expect(() => tierRank("hacker")).toThrow();
    expect(() => tierRank("")).toThrow();
  });

  it.each([
    "constructor",
    "toString",
    "valueOf",
    "__proto__",
    "hasOwnProperty",
    "isPrototypeOf",
  ])("rejeita a chave herdada %s como tier", (tier) => {
    expect(() => tierRank(tier)).toThrow("tier desconhecido");
  });
});

describe("canView", () => {
  it("visitante ve apenas tier visitante", () => {
    expect(canView("visitante", "visitante")).toBe(true);
    expect(canView("visitante", "assinante")).toBe(false);
    expect(canView("visitante", "admin")).toBe(false);
  });

  it("assinante ve visitante e assinante", () => {
    expect(canView("assinante", "assinante")).toBe(true);
    expect(canView("assinante", "admin")).toBe(false);
  });

  it("admin ve tudo", () => {
    expect(canView("admin", "admin")).toBe(true);
  });
});

describe("filterVisible", () => {
  const chunks = [
    { id: "a", tier: "visitante" },
    { id: "b", tier: "assinante" },
    { id: "c", tier: "admin" },
  ];

  it("filtra por papel", () => {
    expect(filterVisible(chunks, "visitante").map((c) => c.id)).toEqual(["a"]);
    expect(filterVisible(chunks, "assinante").map((c) => c.id)).toEqual([
      "a",
      "b",
    ]);
    expect(filterVisible(chunks, "admin").map((c) => c.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });
});

describe("buildVisibilityClause", () => {
  it("restringe visitantes ao tier publico", () => {
    expect(buildVisibilityClause("visitante")).toBe("tier IN ('visitante')");
  });

  it("assinante inclui visitantes", () => {
    expect(buildVisibilityClause("assinante")).toBe(
      "tier IN ('visitante', 'assinante')"
    );
  });

  it("admin nao restringe", () => {
    expect(buildVisibilityClause("admin")).toBe("1 = 1");
  });

  it("papel invalido lanca (nao gera SQL aberto)", () => {
    expect(() => buildVisibilityClause("' OR 1=1 --")).toThrow();
  });
});

describe("visibleTiersForRole", () => {
  it("retorna apenas o tier publico para visitante", () => {
    expect(visibleTiersForRole("visitante")).toEqual(["visitante"]);
  });

  it("inclui visitante e assinante para assinante", () => {
    expect(visibleTiersForRole("assinante")).toEqual(["visitante", "assinante"]);
  });

  it("inclui todos os tiers para admin", () => {
    expect(visibleTiersForRole("admin")).toEqual([
      "visitante",
      "assinante",
      "admin",
    ]);
  });

  it.each([
    "constructor",
    "toString",
    "valueOf",
    "__proto__",
    "hasOwnProperty",
    "isPrototypeOf",
    "unknown",
  ])("falha fechada para papel inválido: %s", (role) => {
    expect(() => visibleTiersForRole(role)).toThrow("tier desconhecido");
  });
});
