# ADR-0001 — Fontes e execução da ingestão no CI

Data: 2026-11-29 · Status: Aceita

## Contexto

O corpus do Cidadão RAG é composto por dados públicos federais:

1. **Leis consolidadas do Planalto** (`www4.planalto.gov.br`) — texto integral,
   parseado por artigo, tier `visitante`.
2. **Proposições da Câmara** (`dadosabertos.camara.leg.br/api/v2`) — ementas de
   PLs em tramitação, tier `assinante` (sinal inicial ruidoso; demonstra a
   fronteira de permissão com conteúdo real, não fictício).
3. **IBGE `servicodados` v3** — agregado 7062 (IPCA15), série mensal,
   tier `visitante`.

## Problemas observados na máquina de desenvolvimento (2026-11-29)

| Fonte | Sintoma | Diagnóstico |
| --- | --- | --- |
| Planalto | `ECONNRESET` no TLS (curl, Node e proxy remoto) | Bloqueio/filtração por rede — host responde ping, handshake não |
| IBGE v3 séries | HTTP 500 genérico (incl. consulta canônica da doc) | Indisponibilidade do lado do servidor IBGE no momento |
| SIDRA | HTTP 403 `"Just a moment..."` | Challenge anti-bot (Cloudflare) |
| Câmara v2 | HTTP 200 | ✅ opera normalmente |

## Decisão

1. **A ingestão roda no GitHub Actions** (schedule `nightly` + `workflow_dispatch`),
   não na máquina local. Motivos: rede limpa dos runners, notebook de
   desenvolvimento limitado, e pipeline agendado exercita o mesmo músculo de
   produção que o portfólio quer demonstrar. O desenvolvimento local usa
   `--fontes=camara` (e as demais quando disponíveis).
2. **Resiliência por fonte é requisito**, não otimização: uma fonte fora do ar
   não derruba a ingestão; o script termina com exit code `2` quando o corpus é
   parcial (CI distingue verde-completo / amarelo-parcial / vermelho-total).
   *Validado empiricamente no dia: IBGE respondeu 500 e o pipeline seguiu.*
3. **Embeddings e carga no Neon também no runner** (Fase 2b), com
   `GEMINI_API_KEY` e `DATABASE_URL` como *repository secrets* — nunca em
   terminal compartilhado, issues ou código.
4. **Planalto é a fonte canônica das leis**; se o bloqueio/TLS persistir dos
   runners, fallback ordenado: espelho `leismbr` → snapshot versionado de HTML
   das 6 leis-semente em `data/fixtures/` (com hash registrado).

## Consequências

- O workflow de ingestão precisa de `continue-on-error` controlado pelo exit
  code, e publicar o artefato `documentos.jsonl` mesmo em execução parcial.
- Corpus parcial não pode sobrescrever carga boa no banco: a carga no Neon só
  roda quando todas as fontes respondem (gate no workflow).
- O golden set da Fase 3 referencia `uriOficial`, então é estável mesmo quando a
  ingestão pula uma fonte.

## Evidência da 1ª execução no runner (2026-11-29)

| Fonte | Resultado no runner |
| --- | --- |
| Câmara | ✅ 100/100 proposições com ementa |
| IBGE v3 séries | ❌ HTTP 500 no servidor IBGE (reproduzido de 3 redes diferentes; endpoint de metadados/`periodos` OK) — esperar recuperação, retry nightly |
| Planalto | ⚠️ HTTP 200 (sem o reset de TLS da rede local) mas **0 artigos parseados nas 6 leis** — hipótese principal: intersticial anti-bot (Anubi/serpro) servida a IPs de datacenter com status 200. Diagnóstico embutido: o script loga tamanho e início do texto decodificado; fallback decidido: snapshots versionados em `data/fixtures/leis/` capturados por rede que acessa o Planalto |

