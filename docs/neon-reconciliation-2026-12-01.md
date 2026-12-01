# Reconciliação do schema Neon

> **Status:** diagnóstico e plano de execução. Nenhuma migration foi aplicada ao Neon por este documento.
>
> **Data do retrato:** 2026-12-01  
> **Base de código:** `main` em `bab40a374f241e859749cbb88d8d0c739a2486a2`  
> **Auditoria consultada:** workflow `Neon Read-only Audit`, run `46742322705`, commit auditado `ce76957f370aada00af6e4adbe7bfbf01b1146b5`, artifact `15539367405`.

## 1. Objetivo e limite

Esta etapa existe para decidir, com evidência estrutural, como alinhar o banco Neon ao histórico versionado em `db/migrations/`.

Até a conclusão dos gates deste documento:

- não executar `npm run migrate`;
- não executar `npm run load`;
- não disparar o workflow `Ingest` com `enable_neon_load=true`;
- não inserir manualmente registros em `schema_migrations`;
- não aplicar DDL/DML diretamente no Neon para “corrigir” diferenças.

A auditoria utilizada é somente leitura. Ela não consultou linhas de usuários, documentos, sessões, tokens ou embeddings. O relatório consultou catálogos PostgreSQL e, se disponível, o histórico `public.schema_migrations`.

## 2. Evidências da auditoria somente leitura

O relatório de 2026-12-01 registrou:

| Item | Resultado observado |
|---|---|
| Role da conexão | `cidadao_rag_auditor` |
| Database | `neondb` |
| PostgreSQL | `18.7 (3190d2f)` |
| Transação | `transaction_read_only = on` |
| Schema encontrado | `public` |
| Tabelas | 4 |
| Colunas | 29 |
| Extensões | `plpgsql` 1.0 e `vector` 0.8.7 |
| `public.schema_migrations` | Não encontrada |
| Schema `auth` | Não apareceu no inventário |

Os indicadores de privilégio inseguros verificados pelo script estavam falsos: a role de auditoria não era superuser, não tinha bypass de RLS, memberships herdadas, privilégios de escrita ou permissões de criação de objetos da aplicação.

**Limitação sobre o destino:** o JSON não registra hostname/endpoint, project ID ou branch ID do Neon. A validação de identidade comprova a role `cidadao_rag_auditor` e o database `neondb`; a validação do alvo também exige um hostname pertencente a `neon.tech`, mas não vincula o relatório a um projeto/branch específico. Portanto, o artifact sozinho não prova qual branch Neon foi auditada. Essa associação precisa ser confirmada no Neon Console, comparando o endpoint configurado no secret com o projeto/branch pretendido, sem revelar a URL ou credenciais.

**Limitação sobre o inventário:** o relatório inclui nomes, tipos e nullability das colunas, constraints, índices e extensões, mas não coleta defaults de colunas, expressões de geração/identity, estado das sequences nem rótulos do enum `chunk_tier`. O artifact demonstra o estado observado naquele run; não prova, sozinho, que o schema corresponde integralmente à migration `0001`.

## 3. Comparação com as migrations versionadas

### 3.1 Migration `0001_initial_schema.sql`

A migration define quatro tabelas no schema `public`:

- `documentos`;
- `trechos`;
- `eval_golden`;
- `query_log`.

A contagem estática das colunas declaradas no arquivo é **31**. O relatório de auditoria encontrou **29 colunas** distribuídas pelas quatro tabelas observadas.

A comparação nominal do JSON identificou exatamente as duas colunas ausentes em `trechos`: `embedding_model` e `embedding_fingerprint`. As outras 29 colunas esperadas aparecem nas quatro tabelas, sem colunas inesperadas; tipos e nullability das 29 colunas presentes coincidem com as declarações de `0001`.

O artifact também registra os quatro índices de chave primária, os dois índices únicos e os três índices secundários esperados: `trechos_tsv_idx` (GIN), `trechos_hnsw_idx` (HNSW com `vector_cosine_ops`) e `trechos_tier_idx` (B-tree). As constraints inventariadas incluem quatro chaves primárias, duas únicas e a FK `trechos.documento_id → documentos.id ON DELETE CASCADE`, além das constraints NOT NULL. Isso confirma a presença dos objetos listados no artifact, mas não certifica expressões de defaults/identity, geração da coluna `tsv`, estado das sequences ou os rótulos do enum `chunk_tier`: esses metadados não são coletados pelo script atual e precisam ser verificados por uma extensão da auditoria somente leitura.

A migration também:

- cria a extensão `vector` se ela ainda não existir;
- cria o tipo `chunk_tier` se ele ainda não existir;
- adiciona `embedding_model` e `embedding_fingerprint` se ausentes;
- cria índices GIN, HNSW e de tier;
- executa um `UPDATE trechos` para preencher modelo e fingerprint em registros que já tenham embedding e ainda não tenham esses metadados.

Portanto, embora não contenha exclusão de tabelas ou registros, **não é correto tratá-la como uma operação sem escrita de dados**: o `UPDATE` pode alterar metadados de trechos existentes.

### 3.2 Migration `0002_better_auth_schema.sql`

A migration cria o schema `auth`, quatro tabelas do Better Auth (`user`, `session`, `account` e `verification`) e seus índices.

O inventário consultado não mostrou o schema `auth`. Isso sugere que a migration ainda não foi aplicada nesse banco, mas a conclusão operacional depende da confirmação do inventário completo e do destino da conexão.

A migration contém `CREATE TABLE` sem `IF NOT EXISTS` para essas tabelas. Não deve ser executada às cegas em um banco cujo estado possa ter mudado depois do artifact.

### 3.3 Ausência do histórico de migrations

O relatório não encontrou `public.schema_migrations`. Assim, não há nesse banco um histórico disponível para comparar versões e checksums com os arquivos do repositório.

O runner em `src/lib/migrations.ts` faz o seguinte:

1. obtém um advisory lock de sessão;
2. cria `schema_migrations` se a tabela não existir;
3. lê as migrations do diretório e calcula SHA-256;
4. valida os registros encontrados no histórico;
5. aplica cada versão que ainda não estiver registrada, em uma transação por arquivo.

O runner **não possui, no estado atual, um fluxo automático de adoção de baseline existente**. Sem histórico, ele considerará `0001` e `0002` pendentes. A idempotência parcial de `0001` não elimina o risco do `UPDATE`, nem comprova compatibilidade estrutural; `0002` também pode falhar se qualquer objeto esperado já existir.

## 4. Risco operacional dos comandos

| Comando/operação | Efeito relevante | Situação nesta etapa |
|---|---|---|
| Workflow `Neon Read-only Audit` | Consulta catálogo e identidade da conexão, sem DDL/DML | Permitido para nova evidência |
| `npm run migrate` | Cria histórico e aplica migrations pendentes | **Bloqueado até reconciliação** |
| `npm run load` | Executa migrations e depois faz upsert/updates/deleções de trechos e grava embeddings | **Bloqueado até reconciliação e autorização separada** |
| Workflow `Ingest` agendado | Coleta fontes e publica artifact; não faz carga no Neon | Não autoriza escrita no Neon |
| Workflow `Ingest` manual com `enable_neon_load=false` | Mantém a etapa de carga desabilitada | Não aplica migrations |
| Workflow `Ingest` manual com `enable_neon_load=true` | Pode executar migrations e carga se a ingestão terminar com sucesso | **Não autorizar nesta etapa** |

O input `enable_neon_load` tem default `false`, mas isso não protege contra uma execução local explícita de `npm run migrate` ou `npm run load`. Esses comandos continuam sendo operações independentes.

## 5. Plano de reconciliação

### Gate A — Confirmar o inventário atual

- [ ] Confirmar no Neon Console que o endpoint usado pelo secret `NEON_AUDIT_DATABASE_URL` corresponde ao projeto/branch pretendido; o artifact atual não identifica endpoint ou branch.
- [ ] Conferir os nomes exatos das quatro tabelas e das 29 colunas, tipos e nullability já presentes no artifact.
- [ ] Estender a auditoria somente leitura para coletar defaults, expressões de geração/identity, sequences e rótulos do enum `chunk_tier`.
- [ ] Confirmar a presença e a versão da extensão `vector`.
- [ ] Confirmar novamente se `auth` e `public.schema_migrations` continuam ausentes.
- [ ] Se o artifact não estiver disponível ou o banco tiver mudado, gerar novo relatório somente leitura antes de prosseguir.

### Gate B — Produzir o diff estrutural

- [ ] Comparar o inventário real com o resultado esperado de `0001_initial_schema.sql`.
- [x] Identificar nominalmente as duas colunas de diferença: `trechos.embedding_model` e `trechos.embedding_fingerprint`.
- [ ] Comparar tipo, dimensão do vetor, nullability, defaults, constraints, índices e enum.
- [ ] Comparar o schema `auth` com o resultado esperado de `0002_better_auth_schema.sql`.
- [ ] Registrar cada diferença como: compatível, ausente, divergente ou ainda não verificada.

### Gate C — Testar fora do Neon

- [ ] Aplicar as migrations em PostgreSQL descartável com a mesma versão principal e extensão pgvector compatível.
- [ ] Reproduzir, em ambiente descartável, o schema observado no Neon, sem trazer dados pessoais ou segredos para o repositório.
- [ ] Testar a estratégia proposta para esse estado existente, inclusive rollback e segunda execução.
- [ ] Verificar o histórico e os checksums gerados pelo runner.
- [ ] Não usar o Neon de produção como ambiente de teste.

### Gate D — Escolher a estratégia

Depois do diff, registrar uma decisão explícita:

- **Adoção da baseline:** somente se a estrutura existente for comprovadamente equivalente à migration e houver um mecanismo explícito, revisado e testado para registrar essa baseline sem reaplicar efeitos colaterais.
- **Migração corretiva/forward:** se houver divergências reais, preparar novas migrations pequenas e versionadas, preservando as migrations já publicadas.
- **Investigação adicional:** se não for possível demonstrar equivalência ou prever o efeito sobre os dados, interromper a operação e coletar evidência adicional.

Não editar migrations já aplicadas e não inserir checksums manualmente como atalho.

### Gate E — Preparar a operação controlada

- [ ] Confirmar projeto e branch no Neon Console e comparar o endpoint com o secret operacional sem expor credenciais; a identidade de conexão confirma apenas role/database e o domínio Neon.
- [ ] Fazer backup/snapshot antes de qualquer escrita.
- [ ] Documentar o procedimento de restauração e o critério para interromper a execução.
- [ ] Revisar permissões da credencial operacional; a role de auditoria não deve ser reutilizada para escrita.
- [ ] Revisar o plano e os comandos exatos antes da execução.
- [ ] Obter autorização explícita para a operação no banco.

### Gate F — Verificação posterior

- [ ] Reexecutar a auditoria somente leitura.
- [ ] Conferir schema, tabelas, colunas, constraints, índices e extensões.
- [ ] Conferir versões, nomes e checksums de `schema_migrations` contra os arquivos versionados.
- [ ] Confirmar que o resultado corresponde à estratégia aprovada.
- [ ] Só então planejar e autorizar separadamente a carga de documentos e embeddings.

## 6. Critérios de conclusão

A reconciliação estará concluída somente quando:

1. o diff entre schema real e migrations estiver documentado sem diferenças desconhecidas;
2. a estratégia de adoção ou migração tiver sido testada fora do Neon;
3. backup e rollback estiverem definidos;
4. a operação controlada tiver sido aprovada e executada;
5. uma nova auditoria somente leitura confirmar o estado final e o histórico de checksums.

Até lá, o estado correto é **schema observado com duas colunas ausentes em `trechos`, inventário complementar ainda incompleto, baseline não reconciliada e migrations no Neon não autorizadas**.

## 7. Pendências documentais relacionadas

- A PR #1 (`docs: estado do projeto + crônica técnica do dia 1`) permanece aberta e seus arquivos foram escritos em 2026-11-29. Não mesclar sem atualizar os trechos sobre migrations, estado do banco e roadmap.
- O README afirma que o gate de recall bloqueia merge no CI, mas `.github/workflows/eval.yml` usa `continue-on-error: true` em eventos `pull_request`. A descrição do README deve ser alinhada ao comportamento real do workflow.
- A Fase 2/Fase 3 do README precisa ser revisada com base no código e nos workflows atuais antes de marcar qualquer fase como concluída.

## Referências internas

- [Procedimento de auditoria Neon](neon-readonly-audit.md)
- [Política e runner de migrations](database-migrations.md)
- [Migration 0001](../db/migrations/0001_initial_schema.sql)
- [Migration 0002](../db/migrations/0002_better_auth_schema.sql)
- [Runner de migrations](../src/lib/migrations.ts)
- [Comando de carga](../scripts/load.ts)
- [Workflow de ingestão e carga](../.github/workflows/ingest.yml)
- [Workflow de avaliação](../.github/workflows/eval.yml)
