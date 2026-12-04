# Auditoria somente leitura do Neon

Este procedimento inspeciona o estado real do banco antes de qualquer aplicação de migration. Ele não executa DDL, DML, migrations, ingestão ou embeddings.

## Pré-requisito obrigatório

Crie uma role PostgreSQL dedicada, sem superuser, sem criação de banco/roles, sem memberships herdadas e sem privilégios de escrita ou leitura de dados da aplicação. Não reutilize `DATABASE_URL` nem `DATABASE_URL_DIRECT` do aplicativo. Para evitar problemas de escape no SQL, prefira uma senha aleatória em hexadecimal (por exemplo, gerada com `openssl rand -hex 32`).

Exemplo para executar manualmente no SQL Editor do Neon, adaptando o nome do banco e substituindo a senha por um segredo aleatório forte:

**Somente para uma role ainda inexistente**, execute primeiro:

```sql
CREATE ROLE cidadao_rag_auditor
  LOGIN
  PASSWORD 'SUBSTITUA_POR_UM_SEGREDO_ALEATORIO'
  NOSUPERUSER
  NOCREATEDB
  NOCREATEROLE
  NOINHERIT
  NOREPLICATION
  NOBYPASSRLS
  CONNECTION LIMIT 3;
```

Como você já criou a role, não execute o comando `CREATE ROLE` novamente. Execute o bloco abaixo com uma conta administrativa do Neon para ajustar os privilégios e remover eventuais grants amplos concedidos pela configuração anterior:

```sql
GRANT CONNECT ON DATABASE SEU_BANCO TO cidadao_rag_auditor;
GRANT USAGE ON SCHEMA public TO cidadao_rag_auditor;

REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM cidadao_rag_auditor;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM cidadao_rag_auditor;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'auth') THEN
    GRANT USAGE ON SCHEMA auth TO cidadao_rag_auditor;
    REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA auth FROM cidadao_rag_auditor;
    REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA auth FROM cidadao_rag_auditor;
  END IF;

  IF to_regclass('public.schema_migrations') IS NOT NULL THEN
    GRANT SELECT ON public.schema_migrations TO cidadao_rag_auditor;
  END IF;
END
$$;
```

O inventário de tabelas, colunas, constraints e índices usa os catálogos do PostgreSQL; não é necessário conceder `SELECT` nas tabelas de aplicação. O único conteúdo de tabela lido pelo relatório é `public.schema_migrations`, caso exista.

Execute a configuração de privilégios com uma conta administrativa do Neon. Não compartilhe a senha no chat, em commits ou em arquivos do repositório.

## Configurar o GitHub

Cadastre um secret de Actions chamado `NEON_AUDIT_DATABASE_URL`, contendo a URL de conexão do Neon para a role `cidadao_rag_auditor`. A URL pode usar `sslmode=require`; o cliente do projeto força validação do certificado TLS.

Não configure esse segredo com uma URL do usuário proprietário, nem copie os segredos `DATABASE_URL` / `DATABASE_URL_DIRECT`.

## Executar

1. Abra **Actions → Neon Read-only Audit**.
2. Clique em **Run workflow**.
3. No seletor **Branch**, escolha `feat/neon-audit-endpoint-identity` para executar a versão que registra o `compute_endpoint_id` sanitizado. A definição do workflow já existe na branch padrão, então o GitHub permite selecionar essa referência para a execução manual.
4. Marque `confirm_read_only` somente depois de confirmar que o secret `NEON_AUDIT_DATABASE_URL` usa a role dedicada `cidadao_rag_auditor`.
5. Consulte o artefato `neon-readonly-schema-audit`; ele deverá conter apenas `endpoint.compute_endpoint_id` e `endpoint.pooled`, sem hostname completo, região ou credenciais.

O workflow não roda em push nem em pull request. O script valida que o hostname pertence ao Neon, rejeita parâmetros que possam redirecionar a conexão e abre uma transação PostgreSQL `BEGIN READ ONLY`. Também interrompe a auditoria se a role tiver memberships herdadas, privilégios de criação, propriedade ou permissões de escrita em tabelas, views, materialized views, foreign tables, sequences ou triggers dos schemas de aplicação.

## O que o relatório contém

- Versão do PostgreSQL, database e role usados.
- Schemas `public` e `auth` existentes.
- Nomes de tabelas, colunas e tipos.
- Constraints e índices.
- Extensões instaladas, incluindo pgvector.
- Histórico `public.schema_migrations`, se existir.

O relatório também registra somente o `compute_endpoint_id` extraído do primeiro rótulo do hostname e um booleano `pooled`. O hostname completo, a região, a URL e as credenciais não são gravados. O sufixo `-pooler` é removido do ID para que conexões diretas e pooladas do mesmo compute tenham a mesma identificação.

Para conferir o destino, abra o projeto no Neon Console, clique em **Connect** e selecione a branch, compute, database e role pretendidos. Compare o `compute_endpoint_id` do artifact com o ID exibido no hostname dessa conexão; confirme também o nome da branch mostrado no modal. O ID do compute, sozinho, não substitui a confirmação do nome do projeto e da branch.

O relatório não consulta linhas de usuários, documentos, sessões, tokens ou embeddings. A auditoria aborta se a role ainda tiver SELECT em qualquer tabela, view, materialized view ou foreign table da aplicação; a única exceção é `public.schema_migrations`, cujo conteúdo contém somente metadados de migrations. Assim, apenas lê o catálogo do PostgreSQL e esse histórico restrito. Também não inclui URL, senha ou outros parâmetros secretos da conexão.

## Próxima decisão

Compare a presença das tabelas e extensões com `db/migrations/0001_initial_schema.sql` e `db/migrations/0002_better_auth_schema.sql`. Identifique se a baseline já foi registrada e se os checksums coincidem. Só depois dessa revisão será preparada uma operação de adoção/aplicação, com backup e plano de rollback; esta auditoria não aplica nada.
