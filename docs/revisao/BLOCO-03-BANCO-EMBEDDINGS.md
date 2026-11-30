# Bloco 3 — Banco de dados, persistência e embeddings

> **Branch:** `review/auditoria-tecnica`  
> **Snapshot de código analisado:** `main` em `e54701d`  
> **Evidência operacional complementar:** Actions run [46330478068](https://github.com/Alex5762/cidadao-rag/actions/runs/46330478068).  
> **Status:** inspeção estática de schema/loader concluída; diagnóstico do Neon somente leitura e testes em banco isolado pendentes.  
> **Alterações no banco e no runtime:** nenhuma.

## 1. Conclusão executiva

A configuração atual de dimensão está coerente: o loader chama `gemini-embedding-001` com dimensão 768 e o schema define `vector(768)`. A carga incremental também consegue identificar trechos cujo texto mudou e zerar o embedding correspondente para recalcular depois.

O problema está no controle do ciclo de vida:
- alterações de documentos/trechos são persistidas por consultas separadas, sem transação explícita de unidade documental;
- rate limit e esgotamento de budget são tratados como interrupção recuperável, mas o script finaliza com código 0;
- o banco guarda o vetor, mas não registra de forma estruturada qual modelo/configuração o gerou;
- o schema é aplicado pelo próprio loader com DDL idempotente, sem histórico de migrations versionadas.

A evidência operacional mostra que o workflow pode ficar verde enquanto a cobertura vetorial está muito baixa. No run 46330478068, o próprio loader terminou informando 2.544 trechos e somente 100 com embedding. Isso não inutiliza a busca lexical, mas impede considerar a busca densa/híbrida pronta.

## 2. Achados

### DB-01 — Upsert documental não é transacional

- **Severidade:** Alta — risco de persistência parcial durante falha de carga.
- **Status:** Confirmado por inspeção estática.
- **Evidências:**
  - `scripts/load.ts`, linhas 147–190: o loader insere/atualiza o documento e executa SELECT/INSERT/UPDATE em cada trecho.
  - Não existe `BEGIN`, `COMMIT` ou `ROLLBACK` envolvendo o conjunto documento + seções.
  - Cada chamada `client.query` executada fora de uma transação explícita é confirmada de forma independente pelo PostgreSQL.
- **Impacto:** se houver erro depois de alguns trechos, as alterações já confirmadas permanecem e a versão documental pode ficar parcialmente atualizada. Uma repetição pode recuperar alguns casos por idempotência, mas o banco pode ser consultado nesse intervalo e não existe garantia de publicação atômica por documento.
- **Correção mínima recomendada:** validar o documento completo antes da persistência e aplicar upsert + reconciliação de suas seções em uma transação por documento. Não envolver a chamada à API Gemini em uma transação longa; primeiro persistir estado de trabalho/pendências de modo seguro, depois gravar embeddings com updates curtos e idempotentes.
- **Teste de regressão exigido:** injetar falha depois de atualizar a seção N; confirmar rollback integral daquele documento e preservação da versão anterior. Confirmar que a transação de um documento não prende a carga de todos os demais.
- **Risco residual:** uma transação por documento exige desenhar cuidadosamente a reconciliação de trechos removidos descrita em DATA-02.

### DB-02 — Loader retorna sucesso mesmo deixando embeddings pendentes

- **Severidade:** Alta para prontidão da busca vetorial; média para o pipeline lexical.
- **Status:** Confirmado por código e por log real.
- **Evidências:**
  - `scripts/load.ts`, linhas 193–224: quando budget termina ou rate limit persiste, o código imprime a quantidade pendente e faz `break`; `rateLimitPuro` só altera o texto do log.
  - Não há condição final que transforme embeddings pendentes em status de carga incompleta ou código de saída não-zero.
  - O workflow `ingest.yml` considera concluído qualquer `npm run load` que termina com código 0.
  - No run 46330478068, o loader registrou: 1 novo, 1.925 alterados, 100 iguais (mais 16 existentes sem embedding, contabilizados como pendentes); 1.942 pendentes; 0 embeddings calculados; banco final com 2.544 trechos, somente 100 com embedding. O job terminou com sucesso.
- **Impacto:** status verde não comunica se o banco está apenas pronto para busca lexical ou se também está pronto para busca vetorial. Uma futura busca híbrida pode operar com cobertura vetorial de aproximadamente 3,9% nesse snapshot.
- **Correção mínima recomendada:** produzir status explícito e verificável para a carga: total elegível, embeddings válidos, pendentes e falhas. Não declarar a etapa de embeddings como completa enquanto houver pendências. O sistema pode continuar aceitando carga lexical parcial apenas se isso for uma política deliberada e a interface/avaliação não utilizar busca densa incompleta.
- **Teste de regressão exigido:** simular rate limit e budget; validar status de saída/outputs distintos para `complete` e `partial`. O workflow deve publicar métricas e não anunciar a parte vetorial como concluída quando restarem pendências.
- **Risco residual:** o cron pode continuar retomando embeddings em várias execuções, mas o estado precisa ser mensurável e não depender da interpretação manual de logs.

### DB-03 — Banco não registra modelo/configuração que gerou cada embedding

- **Severidade:** Média — risco de misturar vetores de modelos/configurações diferentes.
- **Status:** Ausência confirmada no schema atual.
- **Evidências:**
  - `db/schema.sql` guarda somente `embedding vector(768)`; não há coluna de modelo, versão, dimensão efetiva, task type ou data de geração do embedding.
  - `scripts/load.ts` define `EMBED_MODEL` e `EMBED_DIM` no código.
  - A decisão de recalcular usa apenas `conteudo_hash`, calculado a partir de `sec.texto`. Se o modelo/task type mudar e o texto continuar igual, o caminho de conteúdo igual reutiliza o vetor existente.
- **Impacto:** mudar o modelo ou parâmetros de embedding pode deixar vetores antigos coexistindo silenciosamente com vetores novos. O banco não consegue identificar a mistura nem saber qual trecho precisa de re-embedding.
- **Correção mínima recomendada:** registrar um fingerprint de embedding (modelo, dimensão e task type/configuração relevante) por trecho ou por versão do corpus. A decisão de reaproveitar o vetor deve exigir igualdade de hash de conteúdo **e** fingerprint.
- **Teste de regressão exigido:** mesmo texto + modelo/fingerprint diferente deve entrar na fila de embeddings; mesmo texto + mesmo fingerprint deve ser reutilizado.
- **Risco residual:** embedding de consulta deve usar modelo e espaço vetorial compatíveis com os embeddings de documento; validar a chamada de query embedding no Bloco 4.

### DB-04 — Schema sem migrations versionadas

- **Severidade:** Média — risco operacional crescente conforme o schema evolui.
- **Status:** confirmado por estrutura/documentação.
- **Evidências:**
  - A árvore contém somente `db/schema.sql`; não há pasta de migrations ou tabela de controle de versão no schema consultado.
  - `scripts/load.ts`, linhas 136–139, executa o schema inteiro durante a carga.
  - A documentação de estado no PR #1 identifica migrations aplicadas “on the fly” pelo loader como pendência.
- **Impacto:** fica difícil auditar qual mudança de schema foi aplicada, quando foi aplicada, qual versão do código a exige e como proceder em rollback. `CREATE TABLE IF NOT EXISTS` não altera automaticamente colunas/tipos de uma tabela já existente.
- **Correção mínima recomendada:** introduzir migrations numeradas, idempotentes e com histórico de aplicação; manter o bootstrap inicial reproduzível. Não fazer migração destrutiva ou reset do banco atual.
- **Teste de regressão exigido:** aplicar migrations em banco vazio e em cópia de schema legado; repetir sem duplicar; validar ordem, checksum e estado registrado.
- **Risco residual:** é necessário ter backup/restore testado antes de migrations que alterem ou removam estruturas.

### DB-05 — Resposta do serviço de embeddings é validada apenas pela contagem do lote

- **Severidade:** Média/Baixa — validação defensiva insuficiente.
- **Status:** confirmado por inspeção estática.
- **Evidências:**
  - `scripts/load.ts`, linhas 102–106, verifica apenas se `json.embeddings.length` corresponde à quantidade de textos.
  - O código não valida antes de atualizar o banco se cada vetor tem exatamente 768 dimensões, se os valores são números finitos e se todos os itens do array existem.
  - `toVectorSql` serializa o array e o PostgreSQL/pgvector acaba sendo a última validação.
- **Impacto:** resposta malformada pode falhar durante updates de embeddings depois de outros vetores do lote já terem sido confirmados, aumentando o risco de lote parcialmente gravado.
- **Correção mínima recomendada:** validar estrutura, dimensão e valores finitos de todos os vetores do lote antes de iniciar qualquer UPDATE do lote; depois gravar em transação curta por lote.
- **Teste de regressão exigido:** payload sem vetor, dimensão incorreta, NaN/infinito e contagem divergente devem ser rejeitados antes de qualquer update do lote.
- **Risco residual:** manter o erro da API sanitizado para não registrar conteúdo sensível ou dados desnecessários.

## 3. O que está correto e deve ser preservado

- Modelo atual `gemini-embedding-001` e dimensão 768 estão alinhados entre request e coluna `vector(768)`.
- A API de embedding usa `RETRIEVAL_DOCUMENT` para os textos de documento.
- Hash SHA-256 identifica alterações no texto e evita recalcular vetores de conteúdo idêntico, quando o fingerprint do embedding também for igual.
- Os embeddings são gravados em coluna nullable; isso permite representar pendência sem inventar vetores.
- O mecanismo de retry/backoff para HTTP 429 respeita `Retry-After` e o campo `retryDelay` do corpo da resposta.
- A conexão e o processamento usam budget para permitir continuação em execuções futuras (embora a conclusão precise ser explicitada).

## 4. Diagnóstico read-only necessário no Neon

Antes de qualquer reparação ou limpeza, executar apenas consultas SELECT para responder:

1. Quantos documentos existem por `fonte`?
2. Quantos trechos há por documento, incluindo `MAX(ordinal)` e quantidade com/sem embedding?
3. Existem documentos com ordinal descontínuo ou trechos que não correspondem ao corpus atual?
4. Quantos vetores têm a dimensão esperada e quantos estão nulos?
5. Há séries/documentos IBGE distintos com URI duplicada na origem antes do upsert?
6. Qual foi a última execução de carga conhecida e o estado atual da cobertura?

**Não executar DELETE, UPDATE, ALTER, VACUUM ou reingestão corretiva no Neon como parte deste diagnóstico.** Se não houver acesso seguro de leitura, manter a confirmação operacional pendente.

## 5. Não fazer nesta etapa

- Não resetar/recriar o banco Neon.
- Não apagar trechos excedentes antes de comparar o estado persistido com um snapshot íntegro.
- Não recalcular todos os embeddings sem orçamento e plano de retomada.
- Não trocar o modelo Gemini apenas para resolver cobertura.
- Não declarar retrieval denso pronto com base apenas na existência da coluna vetorial.
- Não mover o schema para migrations sem plano de compatibilidade e rollback.

## 6. Encaminhamento

1. Confirmar o estado atual do Neon em modo somente leitura.
2. Fechar os testes de falha/transação usando um banco isolado.
3. Planejar, em branches de correção separadas, mudanças mínimas para transação por documento, estado explícito de embeddings e fingerprint do modelo.
4. Seguir para o Bloco 4 para avaliar o uso real da busca lexical, vetorial, RRF e o golden set.

**Conclusão:** a estrutura atual de banco pode ser mantida. Não existe justificativa para reescrever o loader inteiro, mas existem garantias importantes ausentes em torno de atomicidade, prontidão vetorial e rastreabilidade do modelo. A correção deve ser incremental e acompanhada de testes.
