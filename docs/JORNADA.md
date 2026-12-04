# Jornada — crônica técnica do Cidadão RAG

> Registro histórico dos diagnósticos e decisões. Os relatos abaixo descrevem o que foi observado nas datas indicadas; não devem ser lidos como uma medição operacional atual.

## Dia 1 — 2026-11-29: do esqueleto ao corpus vivo

### Esqueleto e CI (Fase 1)

A stack foi montada sobre Next.js, TypeScript, Tailwind e Vitest. A lógica de domínio nasceu separada da aplicação e foi testada: RBAC fail-closed, chunking com limite garantido e fusão RRF determinística. O primeiro ciclo registrou CI verde.

### A montanha-russa das fontes (Fase 2)

A arquitetura de dados públicos e APIs oficiais encontrou limitações reais em fontes e ambientes de execução.

**1. Planalto: bloqueios e respostas inesperadas.**

- Na rede residencial, o diagnóstico registrou `ECONNRESET` durante TLS, embora o ping respondesse.
- No GitHub Actions, algumas URLs retornaram HTTP 200 com a página inicial do portal, em vez do documento solicitado.
- A solução registrada foi uma escada de fallback: snapshot local, tentativa direta com heurística para detectar a home e Wayback Machine. A URL canônica continua sendo registrada como origem oficial; Wayback é o meio de obtenção.

**2. Parser de leis consolidadas.**

- Foram observadas páginas em mais de uma codificação, incluindo windows-1252 e UTF-16 com BOM. O decoder passou a priorizar BOM, tentar UTF-8 estrito e usar fallback cp1252.
- Um `break` ao encontrar “PRESIDENTE DA REPÚBLICA” encerrava o parse antes dos artigos em algumas páginas. A correção deixou o dedupe decidir quais registros manter.
- Índice, texto vigente e blocos de alterações repetiam rótulos de artigos. A deduplicação passou a manter um registro por rótulo, favorecendo o texto mais longo.
- O diagnóstico mostrou que fixtures inventadas e limpas não reproduziam os problemas do HTML real; testes com conteúdo real foram necessários.

**3. IBGE e disponibilidade externa.**

O registro daquele dia apontou respostas HTTP 500 em consultas da API de séries e bloqueio Cloudflare no SIDRA. A ingestão foi desenhada para tolerar falha parcial por fonte, em vez de descartar todo o corpus. Essa observação é histórica e precisa ser revalidada antes de qualquer afirmação sobre disponibilidade atual.

**4. Cotas de embeddings.**

A cota free do serviço de embeddings limitou a quantidade processada em uma execução. O pipeline recebeu lotes menores, backoff que respeita `Retry-After`/ `retryDelay`, budget inferior ao timeout do job e retomada por hash SHA-256. A carga em mais de uma execução foi tratada como comportamento esperado, não como perda de trabalho.

### O baseline de avaliação (Fase 3)

- O golden set foi conferido contra âncoras existentes no corpus.
- Uma divergência no gabarito da pergunta sobre caderneta foi identificada: o registro apontava Art. 151, enquanto o caso estava configurado com Art. 153.
- A avaliação lexical histórica registrou recall@8 de 71,4%, MRR de 0,575 e zero vazamentos de tier em 28 casos. Esses números pertencem à execução de 2026-11-29.
- A avaliação não exige chave de API de LLM. No workflow atual, porém, o resultado em pull requests é report-only; o acionamento manual é que aplica o limite como falha.

## Continuação — 2026-12-01: migrations e reconciliação segura

A evolução do runner de migrations exigiu separar três situações que não podem ser confundidas: schema validado em banco descartável, schema observado por auditoria read-only e schema operacional do Neon.

**1. Runner e schema de autenticação.**

As migrations passaram a ser numeradas e verificadas por checksum SHA-256, aplicadas em transação e protegidas por advisory lock. O CI usa PostgreSQL descartável para comparar o schema Better Auth gerado pelo CLI com a migration versionada e testar o runner e sua idempotência.

**2. Reconciliação sintética antes de qualquer operação real.**

A PR #31 adicionou uma fixture de schema legado e um teste de integração em PostgreSQL descartável. O teste simula a aplicação das migrations, verifica metadados sintéticos de embeddings e exercita rollback e reexecução idempotente. Isso prova o comportamento do runner naquele cenário controlado; não prova que seja seguro executar as migrations no Neon real.

**3. Auditoria read-only do Neon.**

A auditoria de 2026-12-01 observou quatro tabelas e 29 colunas no schema `public`, sem `schema_migrations` e sem schema `auth`. Duas colunas presentes na migration `0001` não apareceram no resultado da auditoria: `embedding_model` e `embedding_fingerprint`. A migration também contém um UPDATE condicionado à presença de embeddings, cujo volume de impacto não foi medido pela auditoria.

**4. Decisão operacional.**

A identidade exata do destino não estava no artifact read-only. Por isso, a reconciliação real permaneceu bloqueada por gates de identificação do destino, diff estrutural, decisão de baseline, backup/rollback e autorização explícita. Nenhuma escrita no Neon foi realizada durante essa etapa.

## Continuação — 2026-12-03: identidade do endpoint e estado da reconciliação

Uma nova auditoria read-only foi executada pela run [#47140921505](https://github.com/Alex5762/cidadao-rag/actions/runs/47140921505), com sucesso. O relatório continuou restrito a metadados estruturais e registrou database `neondb`, role `cidadao_rag_auditor`, PostgreSQL 18.7, quatro tabelas e 29 colunas em `public`, sem histórico de migrations e sem schema `auth`.

A melhoria da PR #35 permitiu registrar apenas o compute endpoint ID `ep-dry-shape-bdhsclbf` e `pooled: true`, sem armazenar hostname completo, região, URL ou credenciais. A execução foi disparada pela branch GitHub `feat/neon-audit-endpoint-identity`; isso não comprova o nome da branch do banco Neon. A confirmação de projeto e branch no Console continua pendente.

A auditoria confirmou novamente a ausência das colunas `embedding_model` e `embedding_fingerprint` em `public.trechos` e não contou as linhas que receberiam os metadados do UPDATE de `0001`. Nenhuma linha de aplicação foi consultada e nenhuma migration, DDL ou DML foi executada no Neon. A reconciliação real continua bloqueada pelos gates operacionais.

## Princípios que se firmaram

1. Ground truth antes de código: corpus real e evidência reproduzível acima de memória ou intuição.
2. Toda rede precisa de timeout; todo budget precisa caber no timeout do job.
3. Secret ausente no GitHub Actions pode chegar como string vazia, não como `undefined`.
4. Fallback com telemetria transforma falha parcial em estado observável.
5. Avaliação mede regressões, mas só bloqueia aquilo que o workflow realmente configura como bloqueante.
6. Teste sintético comprova o cenário testado; nunca substitui confirmação do destino e plano operacional.
7. Documentar incerteza é melhor do que declarar uma fase concluída sem evidência.

## Continuação — 2026-12-04: integração do endpoint e endurecimento do runner

As PRs que estavam em validação foram integradas à `main`, mantendo separada a validação automatizada em banco descartável da reconciliação operacional do Neon.

**1. Identidade do endpoint (PR #35).**

A PR #35 foi mergeada no commit `268698a63a3376bc253f32c0dde9c5773aee2df8`. A implementação extrai o compute endpoint ID a partir do hostname validado e registra também se a conexão é poolada, sem expor hostname completo, região, URL ou credenciais. O identificador continua sendo uma evidência auxiliar: não substitui a confirmação do projeto e da branch do banco no Neon Console.

**2. Runner de migrations (PR #34).**

Depois da integração da #35, a branch da #34 foi sincronizada com a `main` e validada novamente. A PR #34 foi então mergeada no commit `8f1f655fdf72486ea3bf3e169df11c348be33181`. A correção fixa o `search_path` em `public, pg_temp`, qualifica a tabela de histórico como `public.schema_migrations` e evita que a reconciliação de metadados alcance uma tabela temporária homônima.

**3. Validação automatizada após a integração.**

- A CI #139 e a Eval #102 passaram na versão sincronizada da PR #34 antes do merge.
- Após o merge, a CI de `push` na `main`, run [#47376133290](https://github.com/Alex5762/cidadao-rag/actions/runs/47376133290), concluiu com sucesso.
- O job `quality` aprovou lint, typecheck, 169 testes e build.
- O job `auth-schema` aprovou a comparação do schema Better Auth e a execução do runner, checksums, idempotência e reconciliação sobre PostgreSQL descartável.

Essas evidências validam o código e os cenários sintéticos cobertos pelo CI. Não comprovam a identidade do destino Neon, não medem o volume de linhas que seriam afetadas pelo UPDATE de `0001` e não autorizam a execução de migrations no banco real.

**4. Estado operacional preservado.**

Nenhuma migration, DDL ou DML foi executada no Neon durante os merges. Permanecem pendentes a confirmação de projeto/branch no Console, a contagem agregada de impacto com credencial apropriada somente leitura, a decisão de baseline/migration forward, backup/rollback e autorização operacional explícita.

