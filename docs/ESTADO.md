# Estado do projeto — Cidadão RAG

> Atualizado em 2026-12-04. Este documento registra o estado observado no código da `main` após os merges das PRs #34 e #35. Métricas históricas estão identificadas como históricas; não representam uma leitura em tempo real do Neon.

## O que é

RAG sobre dados públicos brasileiros: legislação consolidada do Planalto, proposições da Câmara e séries do IBGE. O projeto prioriza RBAC aplicado na recuperação, avaliação reproduzível e evolução para respostas com citações verificáveis.

## Arquitetura implementada

```
GitHub Actions
  ├─ CI (pull_request + push na main)
  │   ├─ quality: lint, typecheck, testes e build
  │   └─ auth-schema: PostgreSQL descartável, geração/comparação Better Auth,
  │      runner de migrations, idempotência e fixture sintética de reconciliação
  │
  ├─ ingest.yml (cron 4x/dia + workflow_dispatch)
  │   ├─ scripts/ingest.ts: Planalto, Câmara e IBGE
  │   └─ publica data/raw/documentos.jsonl como artefato
  │
  └─ eval.yml (pull_request + workflow_dispatch)
      └─ scripts/eval-retrieval.ts: busca lexical, recall@k, MRR e leaks de tier

Aplicação Next.js — fundação do produto; UI conversacional completa ainda pendente.
```

### Comportamento real dos workflows

- **CI:** o job `quality` executa lint, typecheck, testes e build. O job `auth-schema` depende de `quality` e valida o schema Better Auth e as migrations em PostgreSQL descartável, sem conectar ao Neon.
- **Ingestão:** o agendamento executa a coleta e publica o artefato. A etapa de carga no Neon só roda em `workflow_dispatch` quando `enable_neon_load=true`; o padrão é `false`.
- **Avaliação:** `eval.yml` tem gatilhos `pull_request` e `workflow_dispatch`. Em PR, `continue-on-error` torna a etapa de recall report-only. No dispatch manual, o script retorna falha se recall ficar abaixo do mínimo ou houver vazamento de tier. O workflow não declara `schedule`; portanto, não há avaliação noturna automatizada configurada ali.

## Fontes e pipeline de dados

O código de ingestão possui conectores para:
- **Planalto:** leis consolidadas, com estratégia de fallback para lidar com bloqueios e respostas que não contêm o documento esperado.
- **Câmara:** proposições recentes; o workflow usa `--itens=100`. O código classifica proposições em tramitação como `assinante` para demonstrar a fronteira de RBAC.
- **IBGE:** séries da API de agregados.

Uma execução histórica de 2026-11-29 registrou falhas transitórias nas fontes do IBGE e uso de fallback para o Planalto. Isso é um registro daquele diagnóstico, não uma garantia sobre a disponibilidade atual das APIs. A ingestão parcial preserva a possibilidade de publicar corpus parcial e sinaliza o resultado no workflow.

## Números medidos — referência histórica de 2026-11-29

Os números abaixo foram registrados no estado do projeto naquela data e devem ser novamente medidos antes de serem divulgados como atuais:

| Métrica | Registro histórico | Observação |
|---|---:|---|
| Testes unitários | 44/44 | execução de 2026-11-29 |
| Trechos no banco | 2.543 | seis leis e 100 ementas, conforme registro do projeto |
| Embeddings | aproximadamente 1.000/2.543 | execução limitada por cota free tier |
| Recall@8 lexical | 71,4% | avaliação histórica |
| MRR | 0,575 | mesma avaliação |
| Vazamentos de tier | 0 em 28 casos × 8 posições | mesma avaliação |

Esses registros não substituem uma consulta atual ao banco nem uma nova execução de avaliação.

## Recuperação e segurança

- A avaliação atual em `scripts/eval-retrieval.ts` é lexical; usa o golden set e verifica recall@k, MRR e vazamentos de tier.
- A execução de avaliação nas PRs é informativa. A execução manual é que aplica o limite estrito configurado.
- A biblioteca RRF existe, mas a busca híbrida densa + lexical ainda é uma etapa futura.
- Geração com citações obrigatórias, validação de citação e suíte adversarial completa continuam no roadmap.

## Migrations e estado do Neon

O diretório `db/migrations/` é a fonte versionada do schema. O runner mantém histórico com checksum SHA-256, aplica cada migration em transação e usa advisory lock.

### O que foi validado sem tocar no Neon real

- A PR #31 (`test: simulate Neon legacy schema reconciliation`) foi mergeada na `main`.
- A PR #35 (`feat: identificar compute endpoint Neon sem expor conexão`) foi integrada à `main`; a auditoria passou a registrar somente o compute endpoint ID sanitizado e o indicador `pooled`, sem hostname completo, região, URL ou credenciais.
- A PR #34 (`fix: fixar histórico e migrations no schema public`) foi integrada à `main`; o runner fixa `search_path` em `public, pg_temp`, referencia explicitamente `public.schema_migrations` e inclui proteção/testes para a colisão com tabela temporária `trechos`.
- O CI pós-merge da PR #34, run [#47376133290](https://github.com/Alex5762/cidadao-rag/actions/runs/47376133290), terminou com sucesso. `quality` aprovou lint, typecheck, 169 testes e build; `auth-schema` aprovou a comparação Better Auth e os testes do runner/reconciliação em PostgreSQL descartável.
- O CI executa a reconciliação em PostgreSQL descartável com pgvector, usando fixture sintética de schema legado. O teste cobre aplicação de `0001` e `0002`, preenchimento de metadados de embeddings em registros sintéticos, criação do schema de autenticação, checksums, rollback de migration com falha e idempotência.
- O job `auth-schema` também compara a migration Better Auth com o schema gerado pelo CLI oficial em banco descartável.
- Nenhum desses testes aplica DDL ou DML no Neon real.

### Evidências das auditorias read-only de 2026-12-01 e 2026-12-03

A auditoria de 2026-12-01 observou PostgreSQL 18.7, pgvector 0.8.7 e schema `public` com quatro tabelas e 29 colunas. Não encontrou `public.schema_migrations` nem schema `auth`.

A auditoria mais recente foi executada pelo workflow **Neon Read-only Audit**, run [#47140921505](https://github.com/Alex5762/cidadao-rag/actions/runs/47140921505), concluída com sucesso em 2026-12-03 às 15:38 UTC (12:38 BRT). O artifact `neon-readonly-schema-audit` registrou:

- Modo `READ ONLY`, com `transaction_read_only = on`.
- Database `neondb`, role `cidadao_rag_auditor` e PostgreSQL 18.7.
- Compute endpoint ID sanitizado `ep-dry-shape-bdhsclbf`, com `pooled = true`. A execução usou a branch GitHub `feat/neon-audit-endpoint-identity`, commit `170d38abdafea55662a9e2dacbb13b98de5f6cc9`; isso **não identifica a branch do banco Neon**.
- Apenas o schema `public`, com quatro tabelas e 29 colunas; sem `public.schema_migrations` e sem schema `auth`.
- As colunas `embedding_model` e `embedding_fingerprint` continuam ausentes em `public.trechos`.
- Todos os indicadores verificados de privilégios perigosos da role estavam falsos: superuser, criação de banco/roles, memberships, replicação, bypass RLS, criação de schema/objetos e escrita em relações/sequências.

O artifact não contém hostname completo, região, URL, credenciais, project ID ou branch ID. O endpoint ID é um identificador para conferência, não prova isolada do projeto ou da branch. **A Gate A permanece parcialmente concluída:** é necessário comparar esse ID no Neon Console e confirmar explicitamente o projeto e o nome da branch pretendidos.

A migration `0001_initial_schema.sql` define as colunas `embedding_model` e `embedding_fingerprint`, ausentes na auditoria. Ela também contém um UPDATE que preenche esses metadados em linhas com embedding e metadados nulos. Nenhuma auditoria leu linhas da aplicação nem mediu quantos registros seriam afetados. A consulta agregada de contagem continua pendente, condicionada à confirmação do destino e ao uso de credencial operacional apropriada em modo somente leitura; não se deve ampliar os privilégios da role de auditoria para isso.

A migration `0002_better_auth_schema.sql` cria o schema `auth` e as tabelas Better Auth. Como o histórico de migrations não foi encontrado, não deve ser aplicada cegamente sobre um destino ainda não confirmado.

A correção de identidade do endpoint foi integrada à `main` pela PR #35 (merge commit `268698a63a3376bc253f32c0dde9c5773aee2df8`). A auditoria registrada acima foi executada selecionando a branch GitHub `feat/neon-audit-endpoint-identity` no workflow manual, antes da integração. A branch GitHub escolhida para o workflow e a branch de banco Neon são conceitos distintos; o merge não confirmou a identidade da branch do banco.

A PR #34 (`fix: fixar histórico e migrations no schema public`) também foi integrada à `main` (merge commit `8f1f655fdf72486ea3bf3e169df11c348be33181`). O runner fixa o `search_path` em `public, pg_temp`, qualifica o histórico como `public.schema_migrations` e protege a reconciliação contra resolução indevida de uma tabela temporária `trechos`. O CI pós-merge (run [#47376133290](https://github.com/Alex5762/cidadao-rag/actions/runs/47376133290)) concluiu com sucesso: `quality` e `auth-schema` passaram; a validação ocorreu em PostgreSQL descartável, incluindo runner, checksums, idempotência e reconciliação sintética. A Eval #102 também passou na validação da PR antes do merge, mas não foi um workflow pós-merge.

## Gates para qualquer escrita no Neon

| Gate | Objetivo | Estado |
|---|---|---|
| A | Confirmar inequivocamente projeto, branch e banco de destino | Parcial — endpoint ID obtido; falta confirmar projeto e branch no Neon Console |
| B | Fechar diff estrutural e plano de impacto do UPDATE de metadados | Parcial — duas colunas ausentes identificadas; volume do UPDATE ainda não medido |
| C | Testar reconciliação em fixture sintética isolada | Concluído pela PR #31 |
| D | Escolher e documentar estratégia de baseline/migration forward | Pendente |
| E | Backup/snapshot, rollback testado, credencial mínima, plano exato e autorização explícita | Pendente |
| F | Auditoria read-only pós-operação e comparação com o estado esperado | Pendente |

**Até os gates A, B, D, E e a autorização operacional estarem concluídos, não executar** `npm run migrate`, `npm run load`, nem o workflow Ingest com `enable_neon_load=true`. Não inserir checksums manualmente e não usar a role de auditoria para escrita.

## Próximas etapas

1. Revisar e aprovar este retrato documental.
2. Confirmar o destino do Neon sem expor segredos.
3. Construir o diff estrutural e estimar o efeito do UPDATE sem revelar conteúdo sensível.
4. Decidir a estratégia de adoção e preparar backup/rollback.
5. Só então solicitar autorização explícita para a operação controlada e fazer a auditoria read-only posterior.
6. Evoluir a busca híbrida e a geração com citações, mantendo o estado real separado do desenho-alvo.
