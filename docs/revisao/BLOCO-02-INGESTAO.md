# Bloco 2 — Ingestão e integridade do corpus

> **Branch:** `review/auditoria-tecnica`  
> **Snapshot de código analisado:** `main` em `e54701d`  
> **Evidência operacional:** GitHub Actions run [46330478068](https://github.com/Alex5762/cidadao-rag/actions/runs/46330478068), job `corpus`, 30/11/2026 UTC.  
> **Status:** inspeção estática + leitura de log de execução concluídas; consulta read-only ao banco e testes automatizados de ingestão pendentes.  
> **Alterações de runtime/banco:** nenhuma.

## 1. Conclusão executiva

O pipeline já coleta Planalto e Câmara e tenta IBGE, normaliza os documentos e persiste por upsert incremental no Neon. Porém, a política de corpus parcial descrita na ADR-0001 não é cumprida pelo workflow atual: quando a ingestão termina com código `2` (fonte parcialmente indisponível), a condição da etapa de carga continua verdadeira e o loader grava o JSONL parcial no Neon.

Isso não é apenas uma hipótese estática. O run 46330478068 mostra a fonte IBGE falhando com HTTP 500, a ingestão registrando `fontes com falha: ibge`, e a etapa `Carga no Neon` executando em seguida. O aviso de ingestão parcial foi emitido somente depois da carga.

Também foi confirmado no código que o loader não remove trechos antigos que deixam de existir quando um documento diminui. Na execução consultada, o novo corpus tinha 2.042 seções, mas a contagem final no banco foi 2.544 trechos. Como o banco tinha sido documentado anteriormente com 2.543 trechos (2.443 de leis + 100 proposições), existe uma discrepância de aproximadamente 502 registros que não aparecem no novo JSONL. A hipótese de trechos obsoletos é forte, mas o número exato precisa de consulta read-only agrupada por documento/ordinal antes de qualquer limpeza.

A fonte Planalto também aceita documentos parcialmente parseados: o código só alerta quando uma lei tem menos de cinco artigos e não transforma uma lei com parse parcial em falha de fonte. A execução consultada retornou 27 artigos para a LGPD, quantidade já apontada na documentação do projeto como subparseada (referência aproximada de 70 artigos).

**Nenhum dado foi apagado ou atualizado por esta auditoria.** Os efeitos descritos acima ocorreram na execução de Actions já existente e foram identificados pela leitura de seu log.

## 2. Achados

### DATA-01 — Ingestão parcial ainda dispara carga no Neon

- **Severidade:** Alta — risco de atualizar a base com snapshot incompleto.
- **Status:** Confirmado por código e por execução real.
- **Código:**
  - `.github/workflows/ingest.yml`, linhas 22–26: a etapa captura o código da ingestão e falha somente quando `code == 1`; o código `2` é preservado em `steps.ingest.outputs.exit`.
  - `.github/workflows/ingest.yml`, linha 28: a carga usa `if: steps.ingest.outputs.exit != '1'`, logo o código `2` continua permitindo a execução.
  - `scripts/ingest.ts`, linha 284: falhas por fonte resultam em `process.exitCode = 2`.
- **Contradição:** `docs/ADR/0001-fontes-e-ingestao-no-runner.md`, linha 48, afirma que corpus parcial não pode sobrescrever a carga boa e que o Neon só deve ser atualizado quando todas as fontes respondem.
- **Evidência operacional do run 46330478068:**
  - Planalto: 6 leis processadas.
  - Câmara: 100 proposições com ementa.
  - IBGE: falha HTTP 500.
  - Ingestão: `106 docs / 2042 seções`; log registra `fontes com falha: ibge`.
  - Mesmo assim, `Carga no Neon` iniciou e terminou.
  - O passo final emitiu aviso de corpus parcial após a carga.
- **Impacto:** o banco recebe uma atualização baseada em uma fotografia de fontes incompleta, enquanto o workflow termina verde. Isso viola o contrato operacional documentado e pode ocultar que uma fonte deixou de ser atualizada.
- **Correção mínima recomendada:** fazer a etapa de carga executar somente quando `steps.ingest.outputs.exit == '0'`. Preservar a publicação do artefato parcial para diagnóstico. A execução parcial deve continuar identificável no resumo/resultado do workflow, sem fazer a carga do banco.
- **Teste de regressão exigido:** simular ingestão com código 0, 1 e 2; somente código 0 pode executar `npm run load`; código 2 pode publicar artefato, mas não pode iniciar a conexão com o Neon.
- **Risco residual:** mesmo código 0 só é confiável se as fontes e os documentos individuais tiverem validação de completude suficiente (ver DATA-03).

### DATA-02 — Trechos removidos/encolhidos não são removidos do banco

- **Severidade:** Alta — risco de recuperar conteúdo obsoleto ou duplicado como se fosse atual.
- **Status:** Falha de reconciliação confirmada por inspeção estática; tamanho exato pendente de consulta read-only.
- **Código:**
  - `scripts/load.ts`, linhas 147–184: percorre somente os documentos e ordinais presentes no JSONL atual, faz INSERT/UPDATE, mas não executa DELETE, tombstone ou reconciliação dos ordinais que deixaram de existir.
  - A constraint `UNIQUE (documento_id, ordinal)` em `db/schema.sql` mantém os registros por ordinal; não há uma rotina que remova os ordinais excedentes após um documento encolher.
- **Evidência de escala:** a documentação de estado do projeto associada ao PR #1 reportava 2.543 trechos (aproximadamente 2.443 de leis + 100 ementas da Câmara). No run 46330478068, o JSONL mais recente tinha 2.042 seções e o loader reportou 2.544 trechos no banco ao final. A diferença é de aproximadamente 502 registros que não são representados pela saída atual, assumindo que o mesmo conjunto de documentos é a base da contagem. A soma de artigos do Planalto também caiu de 2.443 para 1.942 no log mais recente.
- **Impacto:** artigos que deixaram de existir na saída atual podem continuar no retrieval lexical/vetorial. Além disso, como o ordinal é usado como identidade operacional da seção, alterações no número/ordem de artigos podem atualizar registros de uma posição com texto diferente e deixar a cauda antiga disponível.
- **Correção mínima recomendada:** introduzir reconciliação por documento somente após validar o documento inteiro. Registrar o conjunto de ordinais/identificadores ativos de cada documento e remover ou desativar trechos ausentes dentro de uma transação por documento. Nunca deletar documentos de uma fonte que falhou ou que não foi incluída naquela execução. Preferir uma chave estável da seção (por exemplo, identificador legal/artigo quando disponível) a depender exclusivamente de ordinal.
- **Teste de regressão exigido:** carregar um documento com 10 seções, depois uma versão válida com 7 seções; após a segunda carga, as 3 seções removidas não podem aparecer em nenhuma query. Simular falha antes do commit e garantir que a versão anterior continua íntegra.
- **Próximo passo antes de qualquer limpeza:** executar consulta read-only no Neon contando por `uri_oficial`, `documento_id`, maior ordinal e embeddings. Não executar DELETE/UPDATE manual durante a auditoria.

### DATA-03 — Lei com parse incompleto é aceita como ingestão válida

- **Severidade:** Média/Alta — incompletude de legislação pode produzir respostas que omitem dispositivos.
- **Status:** Comportamento confirmado; caso LGPD observado no log e documentado anteriormente.
- **Código:** `scripts/ingest.ts`, linhas 132–145:
  - registra aviso se `parsed.artigos.length < 5`;
  - continua com o documento se houver ao menos um artigo;
  - `ingestLeis` falha somente se nenhuma lei produzir artigos suficientes para marcar `algumComArtigos`.
- **Evidência operacional do run 46330478068:** LGPD retornou 27 artigos; a ingestão Planalto seguiu e incluiu as seis leis. O documento `docs/ESTADO.md` do PR #1 também identifica a LGPD como subparseada (27/70).
- **Impacto:** uma página truncada, formato novo ou resposta incorreta com alguns artigos pode ser tratada como documento válido e enviada ao banco. O log não classifica essa lei específica como falha, pois 27 é maior que o limite de cinco.
- **Correção mínima recomendada:** definir critérios de completude por fonte/documento (contagem plausível, marcadores de começo/fim, número de artigos esperado/observado ou checksum/fixture de referência). Se uma lei não passar, marcar a fonte/documento como parcial e impedir a carga automática até a política de atualização ser definida.
- **Teste de regressão exigido:** fixtures reais de cada lei; truncar o HTML no meio e garantir que o documento não seja aceito como completo. Incluir caso LGPD e confirmar os artigos com a fonte oficial.
- **Risco residual:** número de artigos isolado pode variar com alterações legislativas; a validação deve considerar estrutura e versão, não apenas um número rígido.

### DATA-04 — O hash de idempotência não inclui o tier

- **Severidade:** Média — metadado de autorização pode ficar desatualizado.
- **Status:** Comportamento confirmado por inspeção estática.
- **Código:** `scripts/load.ts`, linhas 163–178:
  - o hash é calculado apenas com `sec.texto`;
  - se `conteudo_hash` não mudou, o loader entra no caminho de `continue`;
  - nessa ramificação, o valor de `doc.tier` não é atualizado.
- **Impacto:** se uma seção mantiver o texto, mas o tier for alterado na fonte, a classificação antiga fica no banco. Como o tier participa da autorização, metadados de acesso podem divergir do corpus atual.
- **Correção mínima recomendada:** sincronizar campos mutáveis de metadado (especialmente tier) mesmo quando o texto não mudou; hash de conteúdo deve decidir re-embedding, não impedir atualização de metadados. Alternativamente, incluir metadados relevantes em hash separado.
- **Teste de regressão exigido:** carregar um trecho como `assinante`, depois enviar o mesmo texto como `visitante`; confirmar que o tier persistido é atualizado sem recalcular o embedding.
- **Risco residual:** a regra de negócio que define tiers precisa ser validada no Bloco 1 antes de existir uso comercial.


### DATA-05 — Identificador de documento IBGE colide entre variáveis no mesmo período

- **Severidade:** Alta — perda/sobrescrita lógica de séries distintas quando a fonte IBGE retorna dados.
- **Status:** Colisão determinística confirmada por inspeção estática; não foi possível observar uma carga IBGE bem-sucedida porque o endpoint respondeu HTTP 500 no run consultado.
- **Código:**
  - `scripts/ingest.ts`, linhas 34–37: a ingestão define duas variáveis IBGE, IDs `355` e `1120`.
  - `src/lib/ibge.ts`, linhas 43–77: agrupa linhas por `variavel × periodo` e cria um `NormalizedDoc` separado para cada grupo.
  - Ao criar cada documento, `uriOficial` é `${meta.url}?periodicidade=${periodoFmt}`; o identificador não inclui a variável nem o ID do agregado/variável.
  - `db/schema.sql` declara `documentos.uri_oficial` como `UNIQUE`.
  - `scripts/load.ts`, linhas 148–154, usa `ON CONFLICT (uri_oficial) DO UPDATE`; as seções de cada documento reiniciam o ordinal em zero.
- **Cenário:** quando as variáveis 355 e 1120 retornam dados para o mesmo período, `buildIbgeDocs` produz dois documentos com a mesma URI. O loader resolve ambos para o mesmo `documento_id`. A segunda série sobrescreve ordinais correspondentes da primeira; se tiver menos seções, sobram também ordinais antigos. O título do documento acaba sendo o da última variável processada.
- **Impacto:** as duas séries não podem coexistir corretamente como documentos distintos; parte da informação pode ser perdida/substituída silenciosamente e os metadados do documento ficam representando somente uma das séries.
- **Correção mínima recomendada:** construir uma URI de identidade estável que inclua o ID do agregado, ID da variável e período (ou outro identificador canônico único), mantendo a URL de citação oficial em campo separado/metadado caso necessário.
- **Teste de regressão exigido:** duas variáveis diferentes no mesmo período precisam produzir `uriOficial` distintas; depois de carregar ambas, banco deve conter dois documentos com suas seções próprias e sem sobrescrita cruzada.
- **Risco residual:** a URI citável para o usuário deve continuar sendo uma URL que realmente represente a tabela/consulta correta; não usar um identificador sintético como se fosse URL de origem.

## 3. Evidência adicional: cobertura de embeddings após a última ingestão

No run 46330478068:
- o loader encontrou 1.925 trechos alterados, 1 novo e 100 iguais; mais 16 trechos com conteúdo igual sem embedding (estes entram em pendências sem incrementar os contadores impressos);
- mudanças de texto invalidaram embeddings existentes (`embedding = NULL`);
- a API Gemini respondeu 429 em tentativas sucessivas;
- o loader deixou 1.942 embeddings pendentes para runs seguintes e informou `0 calculados`;
- a contagem final no banco ficou em 2.544 trechos, dos quais somente 100 tinham embedding.

O loader é retomável por desenho e o caminho lexical não depende de embeddings. Portanto, isso **não é classificado isoladamente como perda de dados nem como falha da busca lexical atual**. Entretanto, a busca vetorial só poderá ser considerada pronta quando a cobertura de embeddings estiver medida e compatível com o corpus. A conclusão verde do workflow não deve ser interpretada como “todos os embeddings estão completos”.

## 4. Política e comportamento a preservar

- Preservar a última versão boa do banco quando uma fonte falhar.
- Não apagar um documento apenas porque sua fonte não foi consultada nesta execução.
- Continuar permitindo reprocessamento idempotente e recuperação de rate limit.
- Separar sucesso da coleta, sucesso da reconciliação do corpus e cobertura de embeddings.
- Não alterar a lógica do parser sem fixtures HTML reais que reproduzam o caso.
- Não executar reparação destrutiva no Neon antes de um diagnóstico somente de leitura e plano de rollback.

## 5. Plano de correção mínimo (a executar após fechamento da auditoria)

1. Corrigir a condição do workflow para nunca carregar resultado parcial.
2. Introduzir validação explícita de completude por documento antes de substituir sua versão persistida.
3. Adicionar reconciliação de trechos removidos, restrita aos documentos validados e dentro de transação.
4. Separar hash de texto de sincronização de tier/metadata.
5. Acrescentar testes de integração usando banco efêmero/local ou schema isolado; não usar Neon de produção para simular falhas.
6. Adicionar indicador explícito de embeddings pendentes e impedir ativação de retrieval denso enquanto a cobertura estiver abaixo do critério definido.

## 6. Itens que seguem para o Bloco 3

- Confirmar no Neon, somente com SELECT, a distribuição de trechos/ordinais por documento e a quantidade exata de registros que não correspondem ao corpus atual.
- Examinar modelo, dimensão, task type e versionamento de embeddings.
- Validar se a política de upsert pode deixar transações ou registros parcialmente atualizados após falha.
- Definir estratégia de migration e rollback antes de mudanças de schema.

## 7. Decisão do Bloco 2

**Inspeção estática e evidência operacional concluídas.** Foram confirmadas duas falhas de integridade de alta prioridade (carga parcial no workflow e ausência de reconciliação de trechos removidos), além de parse parcial aceito e metadados tier não sincronizados.

**Não executar refatoração ampla.** Os problemas podem ser tratados com correções pontuais e testes específicos. Antes de tocar no banco, fazer diagnóstico read-only e planejar reconciliação segura.

Próximo passo: Bloco 3 — schema, persistência, embeddings e transações, começando pelo diagnóstico read-only do estado lógico do banco e pela revisão do contrato de embeddings.
