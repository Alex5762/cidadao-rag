# Cidadão RAG

> RAG sobre dados públicos brasileiros — legislação consolidada do Planalto, proposições da Câmara e séries do IBGE — com **RBAC aplicado na recuperação**, avaliação lexical de recall e evolução planejada para respostas com citações verificáveis.

![CI](https://github.com/Alex5762/cidadao-rag/actions/workflows/ci.yml/badge.svg)

## O problema

Assistentes de IA sobre conhecimento público quase sempre tratam o LLM como caixa-preta confiável. Este projeto trata a IA como **um sistema**: a fronteira de permissão existe antes de o modelo receber o contexto, a recuperação é avaliada com um conjunto de casos versionado e a evolução para respostas com citações rastreáveis é parte explícita do roadmap.

## O que já existe

1. **RBAC na recuperação** — os tiers `visitante`, `assinante` e `admin` são considerados na consulta de recuperação; a regra deve ser aplicada antes de qualquer contexto chegar ao modelo.
2. **Baseline de busca lexical e avaliação reproduzível** — golden set mede recall@k, MRR e vazamentos de tier sem depender de chave de LLM.
3. **Pipeline de fontes públicas** — ingestão de legislação do Planalto, proposições da Câmara e séries do IBGE, com resiliência por fonte e publicação de artefato do corpus.
4. **Carga incremental** — runner de migrations, upsert por hash de conteúdo, limpeza de seções obsoletas e embeddings em lotes retomáveis.
5. **Migrations verificáveis** — migrations numeradas, checksums, transações, advisory lock e testes em PostgreSQL descartável no CI.

### Limite atual da avaliação

O workflow `eval.yml` roda nas pull requests e também pode ser acionado manualmente. **Na pull request, a etapa de recall é report-only** (`continue-on-error`); portanto, não bloqueia o merge. No acionamento manual, o limite mínimo de recall e a verificação de vazamento de tier são rígidos. Não há agendamento noturno configurado nesse workflow.

## Arquitetura-alvo

```
Next.js 16 · TypeScript · Tailwind ──────────── Vercel
   └ Postgres + pgvector (Neon)
       BM25 (tsvector) + busca densa → RRF → rerank
       WHERE tier <= papel-do_usuario    ← fronteira de segurança
         └ Gemini → resposta + citações obrigatórias
             └ query_log → custo e latência
```

A arquitetura acima representa o destino do produto. A busca lexical e a biblioteca RRF existem; busca híbrida em produção, geração com citações obrigatórias, telemetria de consultas e UI completa ainda não devem ser apresentadas como funcionalidades concluídas.

Decisões técnicas estão registradas em `docs/ADR/`; o estado operacional detalhado está em [`docs/ESTADO.md`](docs/ESTADO.md), e a história de diagnóstico está em [`docs/JORNADA.md`](docs/JORNADA.md).

## Estado do roadmap

- [x] **Fase 1 — Fundamentos:** Next.js, TypeScript, Tailwind, lógica de domínio, testes unitários e CI de lint, typecheck, testes e build.
- [~] **Fase 2 — Dados e ingestão:** conectores para Planalto, Câmara e IBGE; chunking, loader incremental e embeddings implementados. A carga real controlada no Neon permanece condicionada à reconciliação segura do schema e aos gates operacionais documentados.
- [~] **Fase 3 — Recuperação e avaliação:** baseline lexical, golden set e métricas recall@k/MRR implementados. A busca híbrida densa + lexical ainda está pendente; recall nas PRs é informativo, não um bloqueio de merge.
- [ ] **Fase 4 — Respostas confiáveis:** geração com citações obrigatórias, validação de referências, RBAC fim a fim e suíte de testes adversariais.
- [ ] **Fase 5 — Produto:** UI de chat, rate limit/cost cap, telemetria de custo e latência e demonstração publicada.

## Como rodar

Requer Node.js 26. A versão está fixada em `.nvmrc` e é usada pelos workflows do GitHub Actions.

```bash
npm ci
npm run dev      # http://localhost:3000
npm test         # testes unitários da lógica de domínio
npm run lint
npm run typecheck
npm run build
```

## Banco de dados e segurança operacional

As migrations versionadas ficam em [`db/migrations/`](db/migrations/). O histórico, checksums, runner e política de adoção de baseline estão descritos em [`docs/database-migrations.md`](docs/database-migrations.md).

**Atenção:** `npm run migrate` executa DDL no banco configurado. `npm run load` também aplica migrations e grava documentos/embeddings. Não execute esses comandos contra o Neon até confirmar o destino, revisar backup e rollback e concluir os gates descritos em `docs/ESTADO.md`. O workflow de ingestão agendado apenas coleta e publica o corpus; a carga no Neon é desabilitada por padrão e exige habilitação explícita em uma execução manual.

Variáveis de ambiente ficam em `.env.local` (nunca versionado); use `.env.example` como referência. Incluem `DATABASE_URL`, `DATABASE_URL_DIRECT`, `GEMINI_API_KEY`, `BETTER_AUTH_URL` e `BETTER_AUTH_SECRET`. Não publique valores de secrets nem URLs completas de conexão.

O Better Auth está configurado no servidor. Cadastro e login por e-mail/senha permanecem desativados até a implementação da verificação de e-mail.

## Licença

[MIT](LICENSE) © 2026 Joseph Alexsander
