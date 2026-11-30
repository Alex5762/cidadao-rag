# Migrations do banco de dados

O diretório `db/migrations/` é a fonte de verdade do esquema. Cada arquivo recebe um número sequencial com quatro dígitos e um nome descritivo, por exemplo `0002_add_document_status.sql`.

## Como funciona

- O runner cria `schema_migrations` para registrar versão, nome do arquivo, checksum SHA-256 e data de aplicação.
- As migrations são aplicadas em ordem, uma transação por arquivo.
- Um advisory lock de sessão impede dois processos de aplicarem a mesma versão simultaneamente.
- Antes de aplicar algo novo, o runner verifica se migrations já registradas ainda existem e mantêm o mesmo nome e checksum.
- Uma falha no SQL ou no registro da versão causa rollback; a versão só é considerada aplicada após o commit.

## Comandos

`npm run migrate` aplica migrations sem executar ingestão ou gerar embeddings. Usa `DATABASE_URL_DIRECT` preferencialmente; se ausente, aceita `DATABASE_URL` e emite um aviso. A conexão do comando exige TLS com validação de certificado.

`npm run load` também executa o runner antes de inserir documentos e embeddings. Portanto, uma futura execução do workflow de ingestão aplicará as migrations ainda pendentes.

## Proteção da carga automática no Neon

O passo de carga do workflow exige a variável de repositório `ENABLE_NEON_LOAD` com o valor exato `true`, além de uma ingestão concluída sem erros. Sem essa variável, ou com qualquer outro valor, o workflow pode coletar e publicar o artefato do corpus, mas não executa `npm run load` nem aplica migrations no Neon.

Durante a auditoria, mantenha essa variável ausente ou desabilitada. Na etapa operacional final, a carga só deve ser habilitada depois de confirmar o banco de destino, realizar backup e revisar as migrations pendentes. O comando manual `npm run load` continua sendo uma operação separada e não é bloqueado por essa variável.

## Como criar a próxima migration

1. Consulte o maior número existente e escolha o próximo número livre.
2. Crie um novo arquivo, por exemplo `db/migrations/0002_add_document_status.sql`.
3. Não edite, renomeie ou remova migrations que já foram aplicadas. O checksum existe para detectar exatamente isso.
4. Mantenha a alteração pequena e inclua testes para a lógica TypeScript associada.
5. Revise o SQL pensando em execução transacional e compatibilidade com os dados existentes.

Se uma migration ainda não aplicada falhar, o runner fará rollback e não gravará sua versão no histórico. Corrija-a antes de tentar novamente. Depois de aplicada, evolua o esquema com outro arquivo, nunca reescrevendo o anterior.

## Adoção do esquema existente

`0001_initial_schema.sql` é a baseline idempotente derivada do antigo `db/schema.sql`. Ela cria estruturas ausentes e preserva tabelas e dados existentes; não contém comandos de exclusão de tabelas ou registros. Assim, um banco já inicializado pode registrar a baseline sem precisar recriar o corpus.

**Importante:** esta implementação foi preparada no repositório, mas não foi executada contra o Neon. A primeira aplicação real ainda depende de uma execução operacional controlada, com acesso ao banco correto e backup/rollback revisados.
