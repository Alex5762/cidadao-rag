# Reconciliação do schema Neon

> **Status:** diagnóstico e plano de execução. Nenhuma migration foi aplicada ao Neon por este documento.
>
> **Data do retrato:** 2026-12-01  
> **Base de código para esta revisão:** `main` em `caedc128d22116c255a614a737047970f0aa079e` (merge da PR #31).  
> **Auditoria consultada:** workflow `Neon Read-only Audit`, run `46765209665` (run #4), commit `a28fbe9c15e511bd81357d07cead322da7f1894f`, artifact `15549331620`.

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

Todos os indicadores de privilégio inseguros retornaram `false`: superuser, criação de databases/roles, memberships, replicação, bypass de RLS, criação/propriedade dos schemas de aplicação, leitura/escrita de relações, escrita em sequences e criação de objetos no database. A auditoria foi concluída em transação `READ ONLY`.

**Limitação sobre o destino:** o JSON não registra hostname/endpoint, project ID ou branch ID do Neon. A validação de identidade comprova a role `cidadao_rag_auditor` e o database `neondb`; a validação do alvo também exige um hostname pertencente a `neon.tech`, mas não vincula o relatório a um projeto/branch específico. Portanto, o artifact sozinho não prova qual branch Neon foi auditada. Essa associação precisa ser confirmada no Neon Console, comparando o endpoint configurado no secret com o projeto/branch pretendido, sem revelar a URL ou credenciais.

**Cobertura do novo inventário:** o relatório agora inclui defaults, indicadores e expressões de colunas geradas, modo identity, definição estrutural das sequences e rótulos ordenados de enums. Ele não registra hostname/endpoint nem project/branch ID do Neon, e não informa o contador corrente (`last_value`) das sequences. O endpoint ainda precisa ser conferido no Neon Console, comparando o secret com o projeto/branch pretendido, sem expor a URL.

## 3. Comparação com as migrations versionadas

### 3.1 Migration `0001_initial_schema.sql`

A migration define quatro tabelas no schema `public`:

- `documentos`;
- `trechos`;
- `eval_golden`;
- `query_log`.

A contagem estática das colunas declaradas no arquivo é **31**. O relatório de auditoria encontrou **29 colunas** distribuídas pelas quatro tabelas observadas.

A comparação nominal do artifact identificou exatamente as duas colunas ausentes em `trechos`: `embedding_model` e `embedding_fingerprint`. As outras 29 colunas esperadas aparecem nas quatro tabelas, sem colunas inesperadas; nomes, tipos e nullability das colunas presentes coincidem com `0001`.

O inventário detalhado confirmou também:

- Defaults presentes conforme a baseline: `nextval(...)` nos quatro IDs `bigserial`, `now()` nas datas de coleta/criação, `visitante` nos tiers que têm default, `0` nos contadores/custo e `false` em `query_log.respondido`.
- `trechos.tsv` é `tsvector`, `STORED`, com expressão `setweight(to_tsvector('portuguese'::regconfig, texto), 'A'::"char")`, equivalente à expressão declarada na migration.
- Quatro sequences vinculadas aos IDs de `documentos`, `eval_golden`, `query_log` e `trechos`. Todas são `bigint`, start 1, incremento 1, mínimo 1, máximo `9223372036854775807`, cache 1 e sem ciclo.
- Enum `public.chunk_tier` com valores e ordem `visitante`, `assinante`, `admin`.
- Nove índices: quatro PK, dois únicos e os três índices secundários esperados (`trechos_tsv_idx` GIN, `trechos_hnsw_idx` HNSW com `vector_cosine_ops` e `trechos_tier_idx` B-tree). As constraints incluem quatro PK, duas UNIQUE, uma FK com `ON DELETE CASCADE` e as constraints NOT NULL esperadas.

Assim, nos metadados capturados pelo relatório, o schema observado coincide com `0001` exceto pelas duas colunas de metadados ausentes. O artifact não consulta linhas das tabelas, então não informa quantas linhas seriam afetadas pelo `UPDATE` da migration.

A migration também:

- cria a extensão `vector` se ela ainda não existir;
- cria o tipo `chunk_tier` se ele ainda não existir;
- adiciona `embedding_model` e `embedding_fingerprint` se ausentes;
- cria índices GIN, HNSW e de tier;
- executa um `UPDATE trechos` para preencher modelo e fingerprint em registros que já tenham embedding e ainda não tenham esses metadados.

Portanto, embora não contenha exclusão de tabelas ou registros, **não é correto tratá-la como uma operação sem escrita de dados**: o `UPDATE` pode preencher `embedding_model` e `embedding_fingerprint` em trechos já existentes com embedding. A auditoria não consultou dados da aplicação, então a quantidade de linhas afetadas continua desconhecida.

**Evidência histórica sobre a origem esperada dos vetores:** o loader versionado no commit `91d5b69768bbb0c60039624d8fdc89890de40581` usava `gemini-embedding-001`, 768 dimensões, endpoint `v1beta`, tarefa `RETRIEVAL_DOCUMENT` e `outputDimensionality=768`. O perfil atual em `src/lib/embedding-profile.ts` mantém esses mesmos parâmetros; o teste `src/lib/embedding-profile.test.ts` confirma que seu fingerprint é exatamente `7926e0d20adff12e9923fa9e570a4d7a7c6d1658ab06d74e49ca12dd4d2fa068`, o valor usado no UPDATE da migration. Isso dá suporte à identidade que a migration atribui aos vetores produzidos pelo loader histórico do próprio projeto.

**Limite importante:** essa evidência prova o perfil configurado no loader versionado, não a procedência individual de cada vetor armazenado no Neon. Como a auditoria não leu linhas e o schema legado não tinha colunas de identidade, não há confirmação por registro de que todos os vetores existentes foram produzidos exclusivamente por esse loader. Se houve gravação externa ou outro gerador, o UPDATE os classificaria incorretamente. A contagem de linhas que atendem ao predicado do UPDATE também continua desconhecida.

#### Quantificação do efeito do UPDATE

Como o inventário encontrou as duas colunas ausentes, a migration as adicionará sem default; portanto, elas começarão nulas em todas as linhas existentes. Nesse estado, o predicado completo da migration (`embedding IS NOT NULL` e as duas colunas de metadados nulas) equivale a contar as linhas de `trechos` com embedding não nulo.

**Depois de confirmar projeto e branch no Gate A**, o operador autorizado pode executar a consulta abaixo no SQL Editor do Neon. Ela abre uma transação somente leitura e retorna apenas dois agregados, sem expor texto, IDs ou vetores:

```sql
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';

SELECT
  COUNT(*) AS total_trechos,
  COUNT(*) FILTER (WHERE embedding IS NOT NULL)
    AS linhas_que_receberao_metadados
FROM public.trechos;

ROLLBACK;
```

O segundo número é a quantidade exata de linhas que o `UPDATE` da `0001` atingiria naquele instante, desde que o schema permaneça como observado. Ele pode mudar se houver cargas concorrentes antes da migration; por isso, a ingestão/carga deverá permanecer congelada entre a contagem e a operação. A consulta faz uma leitura agregada da tabela, mas não retorna dados das linhas.

A role `cidadao_rag_auditor` **não deve receber SELECT** para executar essa contagem: a auditoria foi desenhada para não ler dados de aplicação. Use uma sessão administrativa/operacional autorizada no Console, somente após a confirmação do destino. Se a consulta atingir o timeout, interrompa a medição e reavalie o plano; não amplie privilégios da role de auditoria como atalho.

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

- [x] Conferir quatro tabelas e 29 colunas; os metadados presentes correspondem à baseline, exceto pelas duas colunas ausentes.
- [x] Conferir defaults, coluna gerada `tsv`, parâmetros das quatro sequences e os três rótulos ordenados do enum.
- [ ] Confirmar no Neon Console o projeto/branch de destino, pois o artifact não contém endpoint/project/branch ID.
- [ ] Decidir como medir/estimar o efeito do `UPDATE` de metadados sem expor conteúdo das tabelas.

### Gate B — Produzir o diff estrutural

- [x] Comparar tipos, dimensão do vetor, nullability, defaults, coluna gerada, sequences, enum, constraints e índices de `0001`; única diferença observada: as duas colunas de metadados ausentes.
- [x] Confirmar que o schema `auth` e `public.schema_migrations` não aparecem no relatório.
- [ ] Confirmar o endpoint/projeto/branch do Neon.
- [ ] Registrar formalmente a estratégia de aplicação e o tratamento do `UPDATE`.

### Gate C — Testar fora do Neon

- [x] Aplicar as migrations em PostgreSQL descartável com a mesma versão principal e extensão pgvector compatível.
- [x] Reproduzir, em ambiente descartável, o schema observado no Neon, sem trazer dados pessoais ou segredos para o repositório.
- [x] Testar a estratégia proposta para esse estado existente, inclusive rollback e segunda execução.
- [x] Verificar o histórico e os checksums gerados pelo runner.
- [x] Não usar o Neon de produção como ambiente de teste.

**Resultado comprovado antes do merge:** PR #31 (head `a7516ab287c14489d4d3549812c8732ba1be5093`) foi integrada à `main` pelo commit `caedc128d22116c255a614a737047970f0aa079e`. O workflow [CI #46767843485](https://github.com/Alex5762/cidadao-rag/actions/runs/46767843485) concluiu com sucesso nos jobs `quality` e `auth-schema`; o workflow [Eval #46767843719](https://github.com/Alex5762/cidadao-rag/actions/runs/46767843719) concluiu com sucesso no job `recall`. Esses resultados são os checks da PR antes do merge; esta referência não afirma que houve uma nova execução após o merge.

O teste usou PostgreSQL 18.7 com pgvector 0.8.7 e um fixture sintético com quatro tabelas/29 colunas, sem `auth` e sem `schema_migrations`. Foram inseridos apenas dois trechos sintéticos com embedding e um sem embedding. O runner oficial aplicou `0001` e `0002`: as duas colunas de metadados foram adicionadas, os metadados foram preenchidos apenas nos trechos sintéticos com embedding, o trecho sem embedding permaneceu com metadados nulos, o schema `auth` foi criado e os checksums SHA-256 coincidiram com os arquivos versionados.

Também foi simulada uma migration `0003` que cria uma tabela e falha com divisão por zero. O teste confirmou rollback do DDL e ausência do registro `0003` no histórico. A execução seguinte do runner oficial aplicou zero migrations, comprovando idempotência.

**Limite da evidência:** o teste prova o comportamento do runner sobre uma cópia sintética do formato do schema observado. Não confirma o endpoint/branch real do Neon, não estima quantas linhas de produção seriam afetadas pelo `UPDATE` e não autoriza executar migrations no banco real.

### Gate D — Escolher a estratégia

Depois do diff, registrar uma decisão explícita:

- **Adoção da baseline:** somente se a estrutura existente for comprovadamente equivalente à migration e houver um mecanismo explícito, revisado e testado para registrar essa baseline sem reaplicar efeitos colaterais.
- **Migração corretiva/forward:** se houver divergências reais, preparar novas migrations pequenas e versionadas, preservando as migrations já publicadas.
- **Investigação adicional:** se não for possível demonstrar equivalência ou prever o efeito sobre os dados, interromper a operação e coletar evidência adicional.

**Estratégia técnica recomendada, ainda não autorizada:** usar o runner oficial para aplicar as migrations pendentes em modo *migration-forward*, sem adoção manual de baseline. Como o histórico está ausente, o runner identificará `0001` e `0002` como pendentes. A `0001` usa criação/adicionamento idempotentes para os objetos que já existem, acrescenta as duas colunas ausentes e executa o backfill cujo impacto precisa ser contado. A `0002` cria `auth`, que não apareceu no inventário. Registrar a `0001` como baseline sem executar seu SQL deixaria as duas colunas ausentes; adotar baseline exigiria outro mecanismo corretivo e não oferece vantagem demonstrada neste cenário. Essa recomendação só pode virar decisão após Gate A, contagem agregada, revisão do backup/rollback e autorização explícita no Gate E.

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

Até lá, o estado correto é **schema observado compatível com os metadados capturados de `0001`, exceto pelas colunas `trechos.embedding_model` e `trechos.embedding_fingerprint`; schema `auth` e histórico ausentes; projeto/branch do endpoint ainda a confirmar; migrations no Neon não autorizadas**.

## 7. Atualização documental relacionada

- A PR #1 (`docs: estado do projeto + crônica técnica do dia 1`) foi fechada em 2026-12-02 como substituída, sem merge. Sua atualização documental foi refeita diretamente sobre a `main` na PR #33.
- A PR #33 (`docs: atualizar estado real do projeto e roadmap`) atualiza o README, adiciona `docs/ESTADO.md` e `docs/JORNADA.md`, e corrige a descrição do pacote em `package.json`. Na revisão desta documentação, seus checks CI #119 (`quality` e `auth-schema`) e Eval #85 (`recall`) haviam concluído com sucesso.
- O README atualizado na PR #33 descreve que a avaliação em pull requests é report-only e que o dispatch manual aplica o limite estrito. Também distingue baseline lexical implementada de busca híbrida ainda pendente.
- Este relatório mantém escopo específico na reconciliação do schema Neon; a PR #33 trata do estado geral do projeto e do roadmap. As alterações são complementares, mas independentes, e exigem revisão própria antes de qualquer integração.

## Referências internas

- [Procedimento de auditoria Neon](neon-readonly-audit.md)
- [Política e runner de migrations](database-migrations.md)
- [Migration 0001](../db/migrations/0001_initial_schema.sql)
- [Migration 0002](../db/migrations/0002_better_auth_schema.sql)
- [Runner de migrations](../src/lib/migrations.ts)
- [Comando de carga](../scripts/load.ts)
- [Workflow de ingestão e carga](../.github/workflows/ingest.yml)
- [Workflow de avaliação](../.github/workflows/eval.yml)
