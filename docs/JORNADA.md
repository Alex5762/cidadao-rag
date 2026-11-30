# Jornada — crônica técnica do cidadao-rag

> Por que este arquivo existe: em entrevista, o que diferencia quem constrói sistemas
> não é o código final — é a lista de bugs reais enfrentados e como foram diagnosticados.
> Tudo aqui é verídico, com evidência nos runs do Actions e no histórico de commits.

## Dia 1 — 2026-11-29: do esqueleto ao corpus vivo (6 commits)

### Esqueleto e CI (Fase 1)
Stack escolhida por evidência, não por moda: as versões do `bravura-militar-app`,
que já tinha CI verde (Next 14.2.35 · TS 5.5 · Tailwind 3.4 · vitest 2). Primeiro
push, primeiro run: verde. Lógica de domínio nascida pura e testada (RBAC fail-closed,
chunking com limite garantido, RRF determinístico).

### A montanha-russa das fontes (Fase 2)
A tese de arquitetura (dados públicos, APIs oficiais, tudo grátis) colidiu com o
mundo em quatro frentes no mesmo dia:

**1. Planalto bloqueia duas vezes, de jeitos diferentes.**
- Da rede residencial do desenvolvedor: `ECONNRESET` no TLS — ping responde,
  handshake morre. Testado em Node, curl e PowerShell: só navegador passa.
  (Provavelmente middlebox por fingerprint não-browser.)
- No GitHub Actions: HTTP **200** mas com a HOME do portal (199 KB idênticos
  para qualquer URL) — geo-block suave contra IPs de datacenter.
- **Solução:** escada de resiliência `snapshot local → direto (com heurística
  "isto é a home?") → Wayback Machine` via API `archive.org/wayback/available`
  + sufixo `id_` para o HTML original sem toolbar. 6/6 leis. A URL canônica
  continua registrada como `uri_oficial` — Wayback é meio, não origem.

**2. O parser e as consolidadas.** Cada página do Planalto é um campo minado
diferente; a série de bugs, pela ordem em que o eval de âncoras expôs:
- **HTML em 3 codificações:** a maioria em windows-1252, Maria da Penha em
  **UTF-16 com BOM** (as aspas viraram `\u0000`), e o decoder antigo escolhia
  charset por meta tag — 1.229 artigos viraram mojibake silencioso. Fix: BOM
  primeiro, UTF-8 **estrito** (fatal) com fallback cp1252.
- **`break` assassino:** "PRESIDENTE DA REPÚBLICA" encerra o parse — mas em
  leis consolidadas o despacho de promulgação aparece ANTES do primeiro
  artigo. ECA virou 0 artigos. Fix: nunca encerrar; deixar o dedupe filtrar.
- **Três instâncias por artigo:** índice/TOC, texto vigente e blocos de novela
  listam o mesmo `Art. N` repetido; monotonia pura falha porque DL 5.452
  REINICIA a numeração no corpo consolidado. Fix final: **um registro por
  rótulo, vence o texto mais longo** — CLT saltou de 42 → 1.229 artigos.
- Lição cara: fixture inventado (meu, limpo, <p><b>Art. 39.</b>...) validou o
  parser e ESQUELETOU todos os bugs. HTML real só doma parser com teste contra
  o HTML real.

**3. IBGE está fora do ar do lado deles.** v3 séries = HTTP 500 para QUALQUER
parametrização canônica (reproduzido de 3 redes + do runner; `periodos` e
`metadados` funcionam). SIDRA = Cloudflare "Just a moment". O pipeline trata
como corpus parcial (exit 2 → warning, nunca falha-total) e o retry é o cron.
Este bug virou feature de design: a resiliência por fonte foi testada pela
realidade no mesmo dia em que foi escrita.

**4. Free tier é orçamento, não obstáculo.** `gemini-embedding-001` grátis
comporta ~1.000 textos/run; a 4ª tentativa de lote virou 429 sostenido no meio
dos 2.443. Corrigido em camadas: lotes menores, backoff respeitando
`Retry-After`/`retryDelay` do Google, budget da aplicação (12→20 min) MENOR que
o timeout do step, deadline limitando as próprias dormidas, e **retomabilidade
por sha256** — o run que "falhou" na primeira noite não perdeu UMA linha de
trabalho: os 1.000 embeddings feitos foram pulados como `iguais` no run
seguinte. Carga de corpus grande em free tier = processo multi-run por design.

### O gate de qualidade nasce medindo (Fase 3)
- **Golden set sem fé:** cada um dos 28 casos passou por um script de âncoras
  que provou que o texto esperado existe no corpus (e um erro meu escapou —
  caderneta aponta Art. 151, o golden dizia 153 — flagrado pelo próprio eval).
- TSQuery OR com stopwords/acentos normalizados: lexical puro = **71,4% de
  recall@8, MRR 0,575, 0 leaks de tier**. Os 8 misses são exatamente os casos
  de paráfrase que o denso resolve — a avaliação justificando a próxima fase
  com número, não com opinião.
- O gate roda **sem chave de API** (só BM25/tsvector) → pode rodar em todo PR
  sem custo e sem segredo.

## Números do primeiro dia

| | |
|---|---|
| Commits no main | 6 (`bce6b9f`→`e54701d`) |
| Testes | 44 passando |
| Workflows | 3 (CI · Ingest 4x/dia · Eval) |
| Trechos no banco | 2.543 |
| Documentação de decisões | 1 ADR + este arquivo |

## Princípios que se firmaram hoje

1. **Ground truth antes de código**: grep no corpus real > memória do modelo > intuição
2. **Toda rede tem timeout ou vira incidente**; todo budget tem que caber no step
3. **Secret ausente é string vazia**, não undefined — em Actions isso derruba serviço
4. **Fallback hierárquico com telemetria** (a escada) transforma bloqueio em warning
5. **Avaliação paga o ingresso**: ela já pegou um bug do gabarito no primeiro uso
6. Um dia de bugs bem documentados vale mais em entrevista que um mês de tutorial
