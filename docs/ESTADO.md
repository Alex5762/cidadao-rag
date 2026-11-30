# Estado do Projeto

> Última atualização: 2026-11-29 · commits `bce6b9f..e54701d` no main

## O que é

RAG sobre dados públicos brasileiros (leis consolidadas do Planalto + proposições
da Câmara + IBGE quando voltar) com **RBAC aplicado na recuperação** e **avaliação
de recall bloqueando regressão no CI**. A tese: IA tratada como sistema — fronteira
de segurança antes do modelo, qualidade medida, custo rastreado.

## Arquitetura atual (o que já roda de verdade)

```
GitHub Actions ── ingest.yml (cron 4x/dia + dispatch)
   ├─ scripts/ingest.ts → Planalto (escada: snapshot > direto > Wayback)
   │                      Câmara v2 (100 ementas, tier assinante)
   │                      IBGE v3 (500 no servidor deles desde 2026-11-29)
   │                      → data/raw/documentos.jsonl
   └─ scripts/load.ts → Neon: schema idempotente + upsert sha256 (retomável)
                        → embeddings Gemini em lotes com budget e Retry-After

eval.yml (PR: report-only · dispatch: gate duro)
   └─ scripts/eval-retrieval.ts → busca lexical ts_rank no Neon
      → recall@8 / MRR / leaks de tier sobre eval/golden.jsonl (28 casos)

Aplicação (Next) — por enquanto só o esqueleto da Fase 1 (UI vem na Fase 5)
```

## Números medidos (nunca estimados)

| Métrica | Valor | Quando |
|---|---|---|
| Testes unitários | 44/44 | push 2026-11-29 |
| Trechos no banco | 2.543 (6 leis ≈ 2.443 artigos + 100 ementas) | run e54701d |
| Embeddings | ~1.000/2.543 (cotas free enchem por cron) | 2026-11-29 |
| Recall@8 lexical | **71,4%** | eval 46331257740 |
| MRR | **0,575** | idem |
| Leaks de tier no eval | **0** (28 casos × 8 posições) | idem |
| Gates ativos | CI (lint/tsc/test/build) + recall ≥ 0,5 | — |

## Estado das fontes

| Fonte | Status | Detalhe |
|---|---|---|
| Câmara | ✅ | API v2 estável; ementas = tier assinante (demo de RBAC com conteúdo real) |
| Planalto | ✅ via Wayback | geo-block a datacenter (home de 199 KB); escada resolve; LGPD subparsejada (27/70) — open issue |
| IBGE | ⏸ fora do ar | v3 séries = HTTP 500 do lado deles (reproduzido em 3 redes); SIDRA com Cloudflare; retry automático no cron |

## Bugs que já morreram (e o que ensinaram)

1. `??` vs `||` com secret ausente no Actions (string vazia → localhost:5432)
2. `break` em "PRESIDENTE DA REPÚBLICA" — despachos de promulgação vêm ANTES dos artigos
3. Duplicação índice×texto×novela em leis consolidadas → dedupe por rótulo, versão mais longa vence
4. UTF-16 sem aviso (BOM) e windows-1252 virando U+FFFD → BOM + UTF-8 estrito com fallback cp1252
5. Timeout do step < budget + sleep > budget = job morto no backoff → deadline limita as dormidas
6. Fetch sem timeout por requisição = socket travado segura o run → AbortSignal em tudo

## Pendências honestas

- [ ] 1 golden case com gabarito errado (caderneta → Art. 151, não 153) — corrigir e subir gate p/ 0,65
- [ ] Híbrido denso+lexical (RRF já existe como lib testada) quando embeddings completarem
- [ ] LGPD: estrutura da página quebra o parser (artigos com letra e seções aninhadas)
- [ ] Fase 4: geração com citação obrigatória + suíte de chunks Trojan
- [ ] Fase 5: UI chat + rate limit/cost cap + painel custo/latência + deploy Vercel
- [ ] query_log: tabela existe, nada escreve nela ainda
- [ ] Migrations ainda aplicadas "on the fly" pelo load.ts — virar arquivos numerados

## Runbook (como operar)

```bash
# disparar ingestão+carga manual
gh workflow run ingest.yml -R Alex5762/cidadao-rag
# ver números da última avaliação
gh run view <id> -R Alex5762/cidadao-rag --log | findstr recall@
# rodar testes locais (notebook leve: só tsx/vitest, sem next dev se possível)
npm test && npm run typecheck
# secrets atuais: DATABASE_URL (pooled) · DATABASE_URL_DIRECT (migrations) · GEMINI_API_KEY
gh secret list -R Alex5762/cidadao-rag
```

## Roadmap de fases

1. ✅ Esqueleto + lógica pura + CI
2. ✅ Ingestão resiliente + carga retomável + embeddings
3. ✅ Eval de recall com gate (lexical) → 🔄 híbrido
4. ⬜ Geração com citações + RBAC fim-a-fim + suíte anti-injeção
5. ⬜ UI + custo/latência + demo no ar → vitar item 1 da vitrine do perfil GitHub

Detalhes da batalha em [JORNADA.md](JORNADA.md); decisões em [ADR/](ADR/).
