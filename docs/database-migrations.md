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

`npm run load` também executa o runner antes de inserir documentos e embeddings. Portanto, uma execução autorizada de carga aplicará as migrations ainda pendentes.

## Proteção da carga automática no Neon

O workflow agendado coleta as fontes e publica o artefato do corpus, mas nunca executa a etapa de carga no Neon. A execução manual também deixa essa etapa desabilitada por padrão.

Para autorizar uma carga manual, é necessário marcar explicitamente a opção `enable_neon_load` no acionamento do workflow. Sem essa confirmação, o passo de carga é ignorado. A autorização vale somente para aquela execução; não habilita as próximas execuções agendadas ou manuais.

Durante a auditoria, mantenha a opção desmarcada. Na etapa operacional final, uma execução só deve ser autorizada depois de confirmar o banco de destino, realizar backup e revisar as migrations pendentes. O comando `npm run load` executado diretamente fora desse workflow continua sendo uma operação separada e exige cuidado operacional equivalente.

## Schema de autenticação

A migration `0002_better_auth_schema.sql` cria um schema PostgreSQL separado (`auth`) para as tabelas `user`, `session`, `account` e `verification` do Better Auth 1.7.29.

O SQL foi gerado pelo CLI oficial, usando a mesma configuração compartilhada do runtime e um PostgreSQL 18 descartável no GitHub Actions. O pipeline não usa a conexão do Neon. A migration acrescenta duas garantias ao campo `accessTier`: default `visitante` e CHECK permitindo apenas `visitante`, `assinante` e `admin`.

O CI usa a imagem temporária `pgvector/pgvector:0.8.7-pg18` e aplica essa migration somente ao serviço PostgreSQL temporário e testa o default, os três valores permitidos e a rejeição de papéis desconhecidos. Também aplica as migrations `0001` e `0002` por meio do runner oficial em um segundo banco descartável, verifica os checksums registrados contra os arquivos versionados e executa o runner novamente para comprovar idempotência. A imagem temporária inclui pgvector para validar a baseline `0001`. Nenhuma dessas operações conecta ao Neon.

## Como criar a próxima migration

1. Consulte o maior número existente e escolha o próximo número livre.
2. Crie um novo arquivo, por exemplo `db/migrations/0003_add_document_status.sql`.
3. Não edite, renomeie ou remova migrations que já foram aplicadas. O checksum existe para detectar exatamente isso.
4. Mantenha a alteração pequena e inclua testes para a lógica TypeScript associada.
5. Revise o SQL pensando em execução transacional e compatibilidade com os dados existentes.

Se uma migration ainda não aplicada falhar, o runner fará rollback e não gravará sua versão no histórico. Corrija-a antes de tentar novamente. Depois de aplicada, evolua o esquema com outro arquivo, nunca reescrevendo o anterior.

## Adoção do esquema existente

`0001_initial_schema.sql` é a baseline idempotente derivada do antigo `db/schema.sql`. Ela cria estruturas ausentes e preserva tabelas e dados existentes; não contém comandos de exclusão de tabelas ou registros. Assim, um banco já inicializado pode registrar a baseline sem precisar recriar o corpus.

**Importante:** esta implementação foi preparada no repositório, mas não foi executada contra o Neon. A primeira aplicação real ainda depende de uma execução operacional controlada, com acesso ao banco correto e backup/rollback revisados.
