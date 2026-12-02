# Estado do projeto — Cidadão RAG

> Atualizado em 2026-12-01. Este documento registra o estado observado no código da `main` após o merge da PR #31. Métricas históricas estão identificadas como históricas; não representam uma leitura em tempo real do Neon.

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
- O CI executa a reconciliação em PostgreSQL descartável com pgvector, usando fixture sintética de schema legado. O teste cobre aplicação de `0001` e `0002`, preenchimento de metadados de embeddings em registros sintéticos, criação do schema de autenticação, checksums, rollback de migration com falha e idempotência.
- O job `auth-schema` também compara a migration Better Auth com o schema gerado pelo CLI oficial em banco descartável.
- Nenhum desses testes aplica DDL ou DML no Neon real.

### Evidências da auditoria read-only de 2026-12-01

A execução de auditoria somente leitura registrada como run #4 (artifact #15549331620) observou PostgreSQL 18.7, pgvector 0.8.7 e schema `public` com quatro tabelas e 29 colunas. Não encontrou `public.schema_migrations` nem schema `auth`.

A migration `0001_initial_schema.sql` define 31 colunas; a auditoria não encontrou duas colunas de metadados em `trechos`: `embedding_model` e `embedding_fingerprint`. A migration `0001` contém também um UPDATE para metadados dos trechos que já possuem embedding; a auditoria não leu linhas nem mediu quantos registros seriam afetados.

A migration `0002_better_auth_schema.sql` cria o schema `auth` e as tabelas Better Auth. Como o histórico de migrations não foi encontrado e a migration não é segura para execução cega sobre um destino desconhecido, não deve ser aplicada sem um plano de adoção aprovado.

O artifact de auditoria não identificou hostname/endpoint, project ID ou branch ID do Neon. A identidade do destino precisa ser confirmada no Console da Neon, comparando o endpoint com a configuração operacional sem expor a URL ou credenciais.

## Gates para qualquer escrita no Neon

| Gate | Objetivo | Estado |
|---|---|---|
| A | Confirmar inequivocamente projeto, branch e banco de destino | Pendente |
| B | Fechar diff estrutural e plano de impacto do UPDATE de metadados | Pendente |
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
