# Bloco 4 — Retrieval, busca e avaliação

> **Branch:** `review/auditoria-tecnica`  
> **Snapshot de código analisado:** `main` em `e54701d`  
> **Arquivos principais:** `src/lib/retrieval.ts`, `src/lib/rrf.ts`, respectivos testes, `scripts/eval-retrieval.ts`, `eval/golden.jsonl` e workflows.  
> **Status:** inspeção estática e revisão do desenho de avaliação concluídas; testes em banco isolado e reexecução do eval contra snapshot fixo pendentes.  
> **Alterações de runtime:** nenhuma.

## 1. Conclusão executiva

A recuperação que está realmente executável no snapshot é lexical, via PostgreSQL Full Text Search (`tsvector`, `to_tsquery` e `ts_rank`). Há uma função para construir SQL vetorial e uma implementação pura de Reciprocal Rank Fusion (RRF), ambas úteis como base, mas não estão ligadas a um fluxo de consulta. Não existe serviço/rota de consulta que execute lexical + vetorial + RRF no snapshot auditado.

A avaliação executada no Neon mede se cada pergunta encontra pelo menos um resultado que corresponde à URI/âncora esperada no top-k. O código chama essa proporção de `recall@k`, mas o teste descreve explicitamente “fração de perguntas com hit”; quando há um único alvo por pergunta, a métrica é mais bem comunicada como **Hit Rate@k / Success@k**. Recall tradicional exige contabilizar quantos itens relevantes foram recuperados em relação ao conjunto completo de itens relevantes.

O gate de recall não bloqueia PRs hoje: `eval.yml` define `continue-on-error` para eventos de pull request e a branch `main` não exige checks obrigatórios, conforme registrado no Bloco 0. Além disso, o parâmetro de threshold não valida `NaN`, criando um caminho de configuração que passa sem cumprir o limiar.

## 2. Achados

### RAG-01 — Busca atual é lexical com ts_rank, não BM25

- **Severidade:** Média — precisão arquitetural e expectativa de produto.
- **Status:** Confirmado por código.
- **Evidências:**
  - `db/schema.sql` cria `tsvector` gerado a partir de `to_tsvector('portuguese', texto)` e índice GIN.
  - `src/lib/retrieval.ts`, `lexicalSearchSql`, usa `ts_rank(t.tsv, to_tsquery(...))`.
  - Não foi encontrada implementação/configuração BM25 específica no repositório.
  - A documentação oficial do PostgreSQL descreve `ts_rank` como ranking por frequência dos lexemas correspondentes e informa que as funções nativas não usam informação global do corpus: [PostgreSQL — Ranking Search Results](https://www.postgresql.org/docs/current/textsearch-controls.html).
- **Impacto:** chamar o algoritmo atual de BM25 pode levar a conclusões erradas sobre a recuperação, suas propriedades e comparações de desempenho.
- **Correção mínima recomendada:** documentar a implementação como PostgreSQL FTS com `ts_rank` (ou avaliar `ts_rank_cd` se proximidade lexical for relevante). Só chamar de BM25 depois de implementar e avaliar de fato um ranking BM25.
- **Teste de regressão exigido:** documentação e testes distinguem a busca lexical atual de uma futura implementação BM25.
- **Risco residual:** a busca lexical atual continua válida como baseline; não há justificativa para trocar o mecanismo só por nomenclatura.

### RAG-02 — Métrica chamada recall@k mede atualmente Hit Rate@k

- **Severidade:** Média/Alta — integridade das métricas e da decisão de qualidade.
- **Status:** Semântica confirmada por código e teste.
- **Evidências:**
  - `src/lib/retrieval.ts`: `recallAtK` calcula `resultados com rank > 0 / total de perguntas`.
  - `src/lib/retrieval.test.ts` nomeia o comportamento como “fração de perguntas com hit”.
  - `scripts/eval-retrieval.ts` classifica um caso como hit quando pelo menos uma linha no top-k corresponde à URI e ao texto esperado.
  - `eval/golden.jsonl` guarda uma condição-âncora por pergunta, não uma lista completa de todos os chunks relevantes.
- **Impacto:** o número 71,4% pode ser interpretado como recall tradicional, quando na prática expressa a proporção de perguntas com ao menos um alvo encontrado no top-k. O número continua útil, mas o nome precisa corresponder ao que mede.
- **Correção mínima recomendada:** renomear para `hitRateAtK`/Hit Rate@k e manter um alias temporário se necessário, ou ampliar o golden set para definir o conjunto completo de relevantes e implementar recall real por pergunta.
- **Teste de regressão exigido:** exemplos com 1 e múltiplos relevantes comprovam a fórmula divulgada; README, relatório e gate usam o mesmo nome/definição.
- **Risco residual:** não comparar diretamente valores atuais com estudos que usem recall@k tradicional.

### RAG-03 — Busca densa e RRF não estão ligados ao fluxo de execução

- **Severidade:** Alta para a afirmação de arquitetura híbrida; média para o estado atual lexical.
- **Status:** Ausência de integração confirmada por busca de referências.
- **Evidências:**
  - `vectorSearchSql` está definida em `src/lib/retrieval.ts`, mas não foi encontrada chamada no restante do código.
  - `reciprocalRankFusion` aparece no módulo e nos testes unitários, mas não na avaliação ou em uma rota/serviço de consulta.
  - `scripts/eval-retrieval.ts` importa e executa apenas `buildTsQuery` e `lexicalSearchSql`.
  - `retrieval.test.ts` testa somente a consulta lexical, não o SQL vetorial.
  - A busca de referências no repositório não encontrou outro caller para `vectorSearchSql` nem para `reciprocalRankFusion` fora dos respectivos módulos/testes.
- **Impacto:** a arquitetura alvo do README sugere lexical + denso + RRF, mas a experiência real não realiza esse caminho. A cobertura de embeddings pendentes no Bloco 3 reforça que não é seguro tratar a busca vetorial como pronta.
- **Correção mínima recomendada:** não integrar ainda. Primeiro atingir cobertura vetorial rastreável no Bloco 3; depois criar uma função de consulta que gere embedding de pergunta, execute as duas buscas sob o mesmo filtro de tier, aplique RRF e tenha testes de integração.
- **Teste de regressão exigido:** caso conhecido em que lexical e vetorial retornam listas distintas; validar filtro de tier em ambas; provar ordem e deduplicação do RRF na consulta integrada.
- **Risco residual:** embeddings de consulta devem usar modelo/configuração compatível com embeddings de documentos, e o ranking final precisa ser avaliado contra baseline lexical.

### RAG-04 — Consultas por número curto de artigo são descartadas pelo tokenizador

- **Severidade:** Média — falha funcional em um caso de uso jurídico previsível.
- **Status:** Comportamento demonstrável pelo algoritmo atual; impacto no banco ainda não medido.
- **Evidências:**
  - `buildTsQuery` divide a pergunta em tokens e retém somente aqueles com comprimento maior ou igual a 4.
  - Uma pergunta como `Art. 1` resulta em zero tokens e retorna a expressão vazia `''`.
  - O teste atual chama essa saída de “nunca devolve tsquery vazia”, mas não verifica se a expressão vazia encontra algum documento.
- **Impacto:** consultas por artigo, parágrafo ou inciso com numeração curta (por exemplo, artigo 1 ou art. 2º) podem produzir uma query sem termos e não recuperar o trecho, mesmo quando ele existe.
- **Correção mínima recomendada:** reconhecer referências legais numéricas como uma estrutura de consulta separada da remoção de stopwords/tokens curtos; não inserir números isolados de forma indiscriminada em consultas gerais.
- **Teste de regressão exigido:** `Art. 1`, `artigo 2º`, `§ 1º`, incisos e números em perguntas comuns devem ter comportamento explicitamente definido e avaliado.
- **Risco residual:** números sozinhos podem ser ambíguos; o parser deve preservar contexto (artigo/parágrafo/inciso) para evitar falsos positivos.

### RAG-05 — Threshold inválido pode desativar o gate de recall

- **Severidade:** Alta — configuração inválida pode resultar em falso sucesso.
- **Status:** Comportamento confirmado por inspeção estática.
- **Evidências:**
  - `scripts/eval-retrieval.ts` converte o argumento `--min-recall` com `Number(...)`, sem checar `Number.isFinite` ou faixa permitida.
  - O gate reprova apenas quando `recall < minRecall`.
  - Para entrada `--min-recall=abc`, `Number(...)` é `NaN`; a comparação `recall < NaN` é sempre falsa e o script prossegue até imprimir sucesso.
- **Impacto:** um erro de configuração pode transformar o gate em falso positivo, permitindo que uma avaliação abaixo do limiar seja reportada como aprovada.
- **Correção mínima recomendada:** validar `minRecall` como número finito dentro de `[0, 1]` e `topK` como inteiro positivo; falhar imediatamente para qualquer configuração inválida.
- **Teste de regressão exigido:** `abc`, vazio, `NaN`, negativo, maior que 1, zero/negativo para topK devem falhar antes da consulta e nunca resultar em status aprovado.
- **Risco residual:** além da validação do script, o workflow precisa tornar o resultado obrigatório para PRs e a branch precisa exigir os checks.

### RAG-06 — Gate não é merge-blocking em PR e não está exigido pela branch principal

- **Severidade:** Alta — promessa de proteção de qualidade não corresponde à configuração atual.
- **Status:** Confirmado no workflow e no estado de proteção observado no Bloco 0.
- **Evidências:**
  - `.github/workflows/eval.yml` usa `continue-on-error: ${{ github.event_name == 'pull_request' }}` na etapa do gate.
  - Portanto, uma falha de recall em PR é tolerada pelo job.
  - A branch `main` foi consultada como `protected: false`, sem required status checks habilitados.
  - O README declara “Merge bloqueado se regredir”; essa garantia não é verdadeira na configuração observada.
- **Impacto:** regressões de recuperação podem ser reportadas sem impedir a integração do PR.
- **Correção mínima recomendada:** depois de estabilizar o dataset/gate, decidir como tornar o Eval obrigatório. Se o corpus externo não puder ser fixado para PR, manter um golden snapshot local determinístico como check obrigatório e deixar o eval conectado ao Neon como relatório suplementar. Em seguida configurar branch protection/required checks.
- **Teste de regressão exigido:** PR com recall abaixo do limiar fica vermelho e não pode ser integrado por configuração normal do repositório.
- **Risco residual:** branch protection precisa ser confirmada depois de habilitada; workflow verde sozinho não impõe bloqueio.

### RAG-07 — Gabarito da pergunta sobre “caderneta digital” está em conflito com a documentação de estado

- **Severidade:** Média — integridade do golden set.
- **Status:** Discrepância documental confirmada; resposta correta ainda exige validação contra fonte oficial.
- **Evidências:**
  - `eval/golden.jsonl` espera que a consulta “Como funciona a caderneta digital de trabalho do empregado?” encontre `Art. 153`.
  - `docs/ESTADO.md` e `docs/JORNADA.md` registram explicitamente que esse golden case foi identificado como incorreto e que o artigo esperado seria 151.
  - O valor no arquivo golden continua como 153 no snapshot analisado.
- **Impacto:** a avaliação pode penalizar recuperação correta ou premiar um resultado incorreto; isso influencia o score reportado e o gate.
- **Correção mínima recomendada:** abrir a fonte oficial da legislação e confirmar o dispositivo correto; só então atualizar o golden e registrar a referência/trecho que sustenta o gabarito.
- **Teste de regressão exigido:** uma etapa de validação do golden confirma que URI e âncora existem e que a âncora está semanticamente correta, não apenas presente no corpus.
- **Risco residual:** mera presença do texto esperado no banco não prova que o gabarito responde à pergunta.

### RAG-08 — Avaliação depende de corpus Neon mutável em vez de snapshot imutável

- **Severidade:** Média — reprodutibilidade do gate.
- **Status:** Configuração confirmada; corrida concorrente não foi reproduzida.
- **Evidências:**
  - `scripts/eval-retrieval.ts` conecta a `DATABASE_URL` e executa cada caso contra o banco atual.
  - A ingestão roda quatro vezes ao dia no workflow, podendo atualizar o mesmo banco enquanto a avaliação executa.
  - O Eval consulta cada caso separadamente e não fixa uma versão do corpus nem executa avaliação sobre snapshot imutável.
- **Impacto:** duas execuções do mesmo commit podem produzir resultados distintos porque os dados mudaram ou estão sendo atualizados entre consultas.
- **Correção mínima recomendada:** usar corpus versionado/snapshot ou um identificador de versão do corpus para que os casos de eval sejam executados sobre um conjunto consistente. O eval contra Neon atual pode continuar como monitoramento complementar.
- **Teste de regressão exigido:** duas execuções no mesmo commit e mesmo snapshot geram os mesmos resultados; uma ingestão concorrente não altera a avaliação em andamento.
- **Risco residual:** snapshots devem ser atualizados conscientemente quando leis/dados de origem mudarem.

## 3. Recomendações que preservam o código atual

- Manter `ts_rank` como baseline lexical enquanto ele apresentar resultados mensuráveis.
- Manter a função RRF pura e testada; não reescrevê-la antes de existir fluxo híbrido.
- Não habilitar a busca vetorial até DB-02/DB-03 serem resolvidos e a cobertura estar medida.
- Corrigir primeiro validação de parâmetros do gate e gabaritos, pois isso melhora a confiança da avaliação sem trocar algoritmo.
- Expandir o golden set com consultas de artigo curto, perguntas de IBGE, perguntas fora do escopo e respostas sem evidência.
- Separar checks determinísticos do CI de avaliações dependentes do Neon e da disponibilidade de provedores.

## 4. Decisão do Bloco 4

**Inspeção estática concluída; validação experimental pendente.** O baseline lexical é real e pode ser preservado. A busca híbrida ainda não está integrada. O indicador atual deve ser comunicado como hit rate@k, e a garantia de bloqueio de merge precisa de correção de workflow/proteção de branch.

Nenhuma alteração de runtime foi realizada. Próximo passo: Bloco 5 — geração, citações e resistência a conteúdo malicioso, verificando os contratos necessários antes da primeira rota de geração.
