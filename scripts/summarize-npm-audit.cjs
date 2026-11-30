const fs = require("node:fs");

const reportPath = process.argv[2];
if (!reportPath) {
  console.error("Uso: node scripts/summarize-npm-audit.cjs <arquivo-json>");
  process.exitCode = 1;
  return;
}

let report;
try {
  report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
} catch (error) {
  console.error("Não foi possível ler o relatório JSON do npm audit:", error.message);
  process.exitCode = 0; // report-only: falha de rede/registry não bloqueia CI
  return;
}

if (report.error) {
  console.error(
    "npm audit não retornou dados de advisories:",
    report.error.code || "erro desconhecido",
    report.error.summary || report.error.message || ""
  );
  process.exitCode = 0; // report-only
  return;
}

const counts = report.metadata?.vulnerabilities || {};
console.log(
  "Resumo npm audit:",
  JSON.stringify({
    info: counts.info || 0,
    low: counts.low || 0,
    moderate: counts.moderate || 0,
    high: counts.high || 0,
    critical: counts.critical || 0,
    total: counts.total || 0,
  })
);

for (const [name, vulnerability] of Object.entries(report.vulnerabilities || {})) {
  const via = (vulnerability.via || []).map((item) => {
    if (typeof item === "string") return item;
    return [
      item.name || name,
      item.title || "advisory sem título",
      item.url || "URL indisponível",
      item.range ? "range " + item.range : "",
      item.cwe?.length ? "CWE " + item.cwe.join(",") : "",
    ].filter(Boolean).join(" | ");
  });

  console.log(
    JSON.stringify({
      package: name,
      severity: vulnerability.severity,
      direct: vulnerability.isDirect,
      range: vulnerability.range,
      nodes: vulnerability.nodes,
      fixAvailable: vulnerability.fixAvailable ?? false,
      via,
    })
  );
}
