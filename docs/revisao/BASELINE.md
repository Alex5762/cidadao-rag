# Baseline técnico — Cidadão RAG

> **Data da consulta:** 29/11/2026 (fuso America/Sao_Paulo)  
> **Branch auditada:** `main`  
> **Commit auditado:** `e54701d0f4e88a5a2f7f2aac377c454b144a4deb`  
> **Branch de revisão:** `review/auditoria-tecnica`  
> **Status:** baseline remoto concluído; execução local pendente por limitação de rede do ambiente de revisão.

## 1. Resultado executivo

O repositório está em uma etapa inicial funcional do núcleo de dados/RAG: pipeline de ingestão, carga no Neon com embeddings Gemini, busca lexical PostgreSQL e avaliação automatizada já existem. A aplicação Next.js ainda é uma página de apresentação do roadmap; não há fluxo de chat, autenticação ou geração de respostas implementado no snapshot auditado.

As últimas execuções observadas no GitHub para `main` passaram em CI, avaliação manual e ingestão manual. Isso comprova que os workflows concluíram com sucesso nos commits consultados, mas não substitui a reprodução local nem uma auditoria de segurança, integridade ou qualidade dos resultados.

**Nenhum código de aplicação foi alterado nesta etapa.** A branch contém somente a documentação de revisão.

## 2. Integridade da branch de revisão

| Item | Resultado |
|---|---|
| Branch de trabalho | `review/auditoria-tecnica` |
| Commit base | `e54701d` |
| Commit atual da branch após o plano | `7fd88dc` |
| Comparação com `main` | 1 commit à frente, 0 atrás |
| Arquivos diferentes | Somente `docs/revisao/PLANO-DE-REVISAO.md` |
| Alterações na `main` | Nenhuma |

A branch de revisão foi criada diretamente do commit atual de `main`. O commit do plano não contém mudança de runtime.

## 3. Estado do repositório

### Stack e comandos

| Área | Configuração encontrada |
|---|---|
| Framework | Next.js `14.2.35` |
| UI | React / React DOM `18.3.1` |
| Linguagem | TypeScript `5.5.4` |
| Banco | PostgreSQL via `pg`, Neon descrito na documentação |
| Busca vetorial | pgvector, coluna `vector(768)` no schema |
| Testes | Vitest `2.1.8` |
| Estilo | Tailwind CSS `3.4.7` |
| LLM/embeddings | Gemini, usado no script de carga para embeddings |

Scripts declarados em `package.json`:

- `npm run dev`
- `npm run build`
- `npm run start`
- `npm run lint`
- `npm test`
- `npm run typecheck`
- `npm run ingest`
- `npm run load`
- `npm run eval`

### Mapa de componentes versionados

| Área | Caminhos principais | Observação |
|---|---|---|
| Aplicação | `src/app/page.tsx`, `layout.tsx`, `globals.css` | Página de roadmap; sem chat/API visíveis no snapshot |
| Lógica de domínio | `src/lib/` | Chunking, permissões, normalização, Planalto, IBGE, retrieval e RRF |
| Testes unitários | `src/lib/*.test.ts` | 6 arquivos de teste identificados |
| Ingestão | `scripts/ingest.ts` | Coleta e normalização de fontes externas |
| Persistência/embeddings | `scripts/load.ts` | Schema + upsert + embeddings |
| Avaliação | `scripts/eval-retrieval.ts`, `eval/golden.jsonl` | Avaliação lexical contra o banco |
| Banco | `db/schema.sql` | Schema único versionado; não foi identificada pasta de migrations |
| CI/CD | `.github/workflows/ci.yml`, `eval.yml`, `ingest.yml` | Qualidade, eval e ingestão agendada/manual |
| Decisões | `docs/ADR/0001-fontes-e-ingestao-no-runner.md` | ADR de fontes e operação |

Os dados brutos locais `data/raw/` e `data/cache/` estão no `.gitignore`. Não há corpus JSONL versionado no snapshot de `main`; o fluxo descrito publica um artefato do workflow e carrega os dados no banco.

## 4. Evidência de CI e workflows

### Execuções recentes consultadas

| Workflow | Branch/commit | Resultado | Evidência |
|---|---|---|---|
| CI da `main` | `main` / `e54701d` | **Success** | [Run 46330476355](https://github.com/Alex5762/cidadao-rag/actions/runs/46330476355) |
| Eval manual | `main` / `e54701d` | **Success** | [Run 46331257740](https://github.com/Alex5762/cidadao-rag/actions/runs/46331257740) |
| Ingestão manual | `main` / `e54701d` | **Success** | [Run 46330478068](https://github.com/Alex5762/cidadao-rag/actions/runs/46330478068) |
| CI no PR de documentação | `docs/estado-e-jornada` / `42cb0b8` | **Success** | [Run 46332072721](https://github.com/Alex5762/cidadao-rag/actions/runs/46332072721) |
| Eval no PR de documentação | `docs/estado-e-jornada` / `42cb0b8` | **Success** | [Run 46332072690](https://github.com/Alex5762/cidadao-rag/actions/runs/46332072690) |

No CI da `main`, as etapas observadas concluíram com sucesso: `npm ci`, lint, typecheck, testes e build. No Eval manual, `npm ci`, testes unitários e gate de recall concluíram com sucesso. Na ingestão manual, as etapas de ingestão, carga no Neon e publicação do artefato concluíram com sucesso.

Foram observadas execuções manuais anteriores de ingestão com falha ou cancelamento, seguidas de execuções bem-sucedidas. Isso indica que a operação já enfrentou instabilidade e usa reexecuções; não significa que a execução mais recente esteja falhando.

### Ressalvas sobre o significado do verde

- O workflow `eval.yml` define `continue-on-error: ${{ github.event_name == 'pull_request' }}` na etapa do gate. Portanto, em eventos de PR, uma falha nessa etapa é explicitamente tolerada. O sucesso do job de Eval no PR não demonstra, sozinho, que a regressão de recall bloquearia o merge.
- A execução manual de Eval em `main` passou e é a evidência mais forte consultada de que o gate lexical executou e aprovou naquele commit.
- A branch `main` aparece com `protected: false` e sem required status checks habilitados. Logo, o GitHub não está configurado para exigir os checks antes de permitir integração na branch. Esta é uma lacuna de governança a avaliar no bloco de infraestrutura; não foi alterada nesta etapa.

## 5. Estado documental e PRs

- `README.md` em `main` ainda apresenta a Fase 1 como concluída e as Fases 2–5 como pendentes.
- `src/app/page.tsx` também apresenta somente a Fase 1 como concluída.
- Existe o PR aberto [#1 — docs: estado do projeto + crônica técnica do dia 1](https://github.com/Alex5762/cidadao-rag/pull/1), vindo de `docs/estado-e-jornada`. Ele contém `docs/ESTADO.md` e `docs/JORNADA.md`; esses documentos ainda não fazem parte do commit auditado em `main`.
- O PR #1 é documental e seus runs mais recentes de CI e Eval estão verdes. Não foi mesclado durante esta revisão.

A divergência entre README/página e os documentos novos deve ser resolvida depois de revisar a precisão das afirmações técnicas. Não atualizar a vitrine antes de confirmar o comportamento real.

## 6. Limitação de reprodução local

Foi tentado clonar `https://github.com/Alex5762/cidadao-rag.git` para executar `npm ci`, lint, typecheck, testes e build neste ambiente. A tentativa falhou antes do clone por erro de DNS/resolução de `github.com` (`Could not resolve host`).

Assim:
- **Confirmado:** os workflows remotos listados acima concluíram com sucesso.
- **Não confirmado neste ambiente:** reprodução local dos comandos e comportamento local de `npm run dev`.
- **Não executado:** `npm run ingest`, `npm run load` e consultas ao Neon a partir do ambiente de revisão.
- **Não alterado:** banco remoto, secrets, dados e workflows.

Para complementar a evidência local quando houver acesso a um computador com rede, executar na branch de revisão:

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

Não executar `ingest` ou `load` como parte do baseline local.

## 7. Itens a investigar nos próximos blocos

Estes itens são observações de baseline e direcionadores de investigação, não conclusões de auditoria completa.

| ID provisório | Observação | Próximo bloco |
|---|---|---|
| `BASE-01` | README e página inicial parecem desatualizados em relação ao estado descrito no PR #1 | Bloco 7 / documentação |
| `OPS-01` | `main` sem proteção e sem required status checks | Bloco 6 |
| `EVAL-01` | Eval em PR é report-only por `continue-on-error`; confirmar se isso atende à garantia de qualidade pretendida | Bloco 4 |
| `APP-01` | Snapshot não tem rota de chat, API ou autenticação identificável; verificar escopo esperado antes de classificar como pendência | Blocos 1 e 6 |
| `DB-01` | Há um schema SQL único e o PR de estado aponta DDL aplicado pelo loader, sem migrations numeradas | Bloco 3 |
| `OPS-02` | Histórico inclui falhas/cancelamentos em ingestões manuais anteriores, com runs posteriores bem-sucedidos | Bloco 2 / 6 |

## 8. Conclusão do Bloco 0

**Baseline remoto: concluído.** O mapa de componentes, stack, scripts, workflows, branch/PR e estado da documentação está registrado.

**Ressalva:** os comandos não foram reproduzidos localmente por falha de DNS no ambiente. A evidência remota é positiva, mas a reprodução local permanece pendente.

Próximo passo: **Bloco 1 — arquitetura, identidade e segurança**, começando pelo fluxo de autorização e pelo ponto em que o papel/tier do usuário é definido. Nenhuma correção de código deve ser feita antes de confirmar achados nesse bloco.
