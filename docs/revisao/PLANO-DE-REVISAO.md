# Plano de revisão técnica — Cidadão RAG

> **Branch:** `review/auditoria-tecnica`  
> **Base:** `main` em `e54701d`  
> **Status:** Blocos 0–7 consolidados; inspeção estática documentada; testes de integração, consulta read-only ao Neon, triagem npm e validação local pendentes  
> **Regra central:** preservar o que funciona. Não reescrever, substituir ou refatorar por preferência; qualquer mudança de código precisa de evidência, risco identificado, teste de regressão e justificativa.

## 1. Objetivo e resultado esperado

Revisar o Cidadão RAG de ponta a ponta para determinar se a implementação atual é segura, íntegra, reproduzível e confiável o suficiente para evoluir para geração com LLM e uma interface de chat.

A revisão deve produzir:

1. um inventário do que existe e do que realmente está ativo;
2. achados rastreáveis, classificados por severidade e evidência;
3. testes que confirmem ou descartem riscos;
4. correções pequenas e isoladas somente quando necessárias;
5. critérios objetivos para liberar a próxima etapa do produto.

**Fora do escopo inicial:** reescrever a arquitetura, trocar Next.js/PostgreSQL/Neon/Gemini, redesenhar a interface, migrar de provedor ou implementar funcionalidades novas antes de validar a base.

## 2. Regras de segurança e preservação

- Trabalhar nesta branch de revisão, sem commits diretamente em `main`.
- Não apagar dados, tabelas, documentos, embeddings ou secrets.
- Não executar ingestão/carga contra o banco remoto durante auditoria sem necessidade e autorização explícita.
- Começar com inspeção estática, testes locais e consultas somente de leitura.
- Nunca solicitar, imprimir, copiar para issues ou registrar valores de secrets. Conferir apenas presença/configuração quando necessário.
- Não desativar TLS, autenticação, filtros de permissão ou gates para “fazer passar”.
- Não misturar correção, refatoração estética e feature no mesmo commit.
- Antes de qualquer correção: reproduzir o problema, registrar impacto, criar teste que falhe e então corrigir.
- Preservar compatibilidade com o corpus existente e com os fluxos operacionais comprovados.
- Toda mudança de schema deve ser versionada por migration; não aplicar DDL remoto como experimento.
- Quando um achado não puder ser reproduzido, registrá-lo como hipótese/risco pendente, não como bug confirmado.

## 3. Severidade dos achados

| Nível | Definição | Tratamento |
|---|---|---|
| **Crítico** | Exposição de dados, bypass de autorização, corrupção/perda de dados ou credencial comprometida | Interromper avanço; corrigir antes de seguir |
| **Alto** | Resultado incorreto relevante, ingestão inconsistente, citações falsas ou falha que invalida a garantia principal | Corrigir antes da próxima fase dependente |
| **Médio** | Robustez, cobertura, observabilidade ou operação com impacto limitado | Planejar correção priorizada |
| **Baixo** | Legibilidade, manutenção ou melhoria sem risco funcional imediato | Registrar; não refatorar sem benefício demonstrável |
| **Dúvida** | Falta evidência suficiente para concluir | Investigar sem alterar código |

Cada achado deverá conter: ID (ex.: `SEC-01`), arquivo/linha, cenário, evidência, impacto, severidade, teste de reprodução, recomendação mínima e status.

## 4. Blocos de trabalho

### Bloco 0 — Baseline e mapa do sistema

**Objetivo:** estabelecer o estado real antes de avaliar ou alterar qualquer coisa.

**Verificações**
- Confirmar branch, commit base, branches/PRs abertos e workflow runs recentes.
- Mapear módulos, dependências, scripts, schema, workflows, ADRs e documentação.
- Executar localmente, quando viável: `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` e `npm run build`.
- Comparar o roadmap do README e da página inicial com o código e a documentação de estado.
- Identificar quais operações dependem de Neon/Gemini e quais testes são independentes de serviços externos.

**Entregáveis**
- Inventário de componentes e fluxos.
- Baseline de testes/CI com commit e data.
- Lista de comandos reproduzíveis e dependências externas.

**Critério de saída:** sabemos exatamente o que passa, o que não roda sem credenciais e quais afirmações do README estão desatualizadas.

### Bloco 1 — Arquitetura, identidade e segurança (prioridade máxima)

**Objetivo:** validar a fronteira de confiança antes que qualquer contexto chegue ao modelo.

**Verificações**
- Identificar onde a identidade do usuário é autenticada e onde o papel/tier é determinado.
- Confirmar se o tier recebido pela aplicação é confiável ou pode ser controlado pelo cliente.
- Rastrear o fluxo completo: identidade → papel → filtros SQL → trechos recuperados → contexto do LLM.
- Revisar `permissions.ts`, `retrieval.ts` e todos os pontos que montam SQL.
- Testar tiers desconhecidos, entradas inválidas, arrays vazios e papéis de maior privilégio.
- Procurar caminhos alternativos de leitura que não apliquem o mesmo filtro.
- Verificar se `admin` e `assinante` têm semântica de autorização real ou apenas classificação demonstrativa do corpus.
- Revisar tratamento de prompt injection nos documentos e separar instruções do sistema de conteúdo recuperado.
- Verificar exposição de variáveis de ambiente, logs, erros, endpoints e dependências.
- Revisar conexões PostgreSQL e comportamento de TLS, incluindo qualquer fallback para conexão sem TLS/verificação de certificado.
- Conferir permissões mínimas dos workflows e proteção de branches; nunca ler ou divulgar valores secretos.

**Testes esperados**
- Testes negativos para tier inválido e tentativa de elevação de privilégio.
- Testes de integração garantindo que a consulta no banco já exclui trechos não autorizados.
- Teste de regressão que prove ausência de vazamento no conjunto retornado, não apenas em um filtro posterior da aplicação.

**Entregáveis**
- Diagrama de fluxo de identidade e autorização.
- Matriz papel × tier × operação.
- Achados `SEC-xx` e plano de correção.

**Critério de saída:** não existe caminho conhecido em que o cliente escolha seu próprio privilégio ou receba contexto de tier superior.

### Bloco 2 — Ingestão, fontes e integridade do corpus

**Objetivo:** garantir que dados externos sejam transformados em registros completos, rastreáveis e atualizáveis sem deixar conteúdo obsoleto.

**Verificações**
- Auditar ingestão do Planalto, Câmara e IBGE: endpoints, parâmetros, paginação, timeout, retry, rate limit e validação das respostas.
- Verificar se uma resposta HTTP 200 contém de fato o documento esperado (e não uma home, challenge, página de erro ou resposta vazia).
- Validar o fallback Wayback: data do snapshot, conteúdo original, URL canônica, metadados de origem e rastreabilidade da cópia.
- Revisar parser de leis com fixtures reais versionadas; conferir artigos, incisos, parágrafos, artigos com letras, epígrafes e codificações.
- Investigar especificamente a cobertura parcial documentada da LGPD e confirmar a contagem contra a fonte oficial atual.
- Verificar paginação e limites da Câmara; identificar se “100 proposições” é intencional e como novas/alteradas são detectadas.
- Verificar estado e fallback da fonte IBGE sem transformar indisponibilidade temporária em dados inventados.
- Conferir saída JSONL: escrita atômica, registros inválidos, duplicatas, validação de schema e sinalização de corpus parcial.
- Auditar sincronização banco/corpus: documentos e trechos removidos ou reduzidos na fonte podem permanecer no banco? Como desativar/remover com segurança?
- Verificar transações, concorrência, repetição de runs e falha no meio do processamento.
- Conferir se uma ingestão parcial pode atualizar dados válidos de forma inesperada.

**Testes esperados**
- Mesmo corpus executado duas vezes sem duplicar registros.
- Documento encurtado/removido não deixa trechos obsoletos recuperáveis.
- Fonte indisponível não apaga nem invalida a última versão válida.
- HTML de home/challenge não passa como lei válida.
- Parser preserva artigos e referências em exemplos reais.

**Entregáveis**
- Mapa fonte → parser → documento → trecho.
- Política de atualização, remoção e retenção.
- Achados `DATA-xx`.

**Critério de saída:** carga repetida é segura, falhas parciais são explícitas e o banco não mantém conteúdo obsoleto como se fosse atual.

### Bloco 3 — Banco, schema e ciclo de vida dos embeddings

**Objetivo:** validar persistência, consistência e custo operacional.

**Verificações**
- Revisar schema, constraints, índices GIN/HNSW e compatibilidade da dimensão `vector(768)`.
- Confirmar alinhamento entre modelo de embedding, dimensão configurada, task type de documento e task type de consulta.
- Verificar como trechos sem embedding são tratados na busca e como a carga retomável os identifica.
- Revisar hash do conteúdo e o que acontece quando texto, tier, origem ou metadados mudam.
- Verificar transações e comportamento de falha entre upsert do trecho e persistência do embedding.
- Analisar lote, retry, `Retry-After`, deadline e orçamento do free tier.
- Verificar se uma alteração de modelo invalida/recalcula embeddings antigos.
- Revisar índices e plano das consultas com volume realista, sem executar carga pesada no banco de produção.
- Avaliar migrations versionadas e reversíveis; documentar a saída do DDL aplicado “on the fly”.

**Testes esperados**
- Reprocessamento idempotente.
- Falha simulada durante embeddings e retomada sem duplicidade nem associação errada.
- Alteração de conteúdo invalida somente o embedding correspondente.
- Nenhuma mistura silenciosa de dimensões/modelos.

**Entregáveis**
- Matriz de consistência documento/trecho/hash/embedding.
- Plano de migrations, somente se a estratégia atual representar risco.
- Achados `DB-xx`.

**Critério de saída:** estado persistido é consistente, retomável e rastreável, sem exigir reconstrução integral do banco.

### Bloco 4 — Recuperação, busca híbrida e avaliação

**Objetivo:** medir se o sistema encontra o trecho correto e aplica a autorização no próprio retrieval.

**Verificações**
- Auditar normalização, stopwords, tokenização, acentos, palavras curtas, siglas, números de artigos e expressões legais.
- Verificar segurança e semântica de `buildTsQuery` para consultas vazias, longas e adversariais.
- Validar parâmetros e filtro de tier nas consultas lexical e vetorial.
- Diferenciar corretamente `ts_rank`/PostgreSQL full-text search de BM25; não anunciar BM25 enquanto não estiver implementado.
- Verificar se a busca vetorial está realmente ligada ao caminho de execução ou se existe apenas como SQL auxiliar.
- Conferir se RRF combina rankings reais, se deduplica IDs e desempata de forma determinística.
- Revisar o golden set: validade dos gabaritos, diversidade, fonte, tier, múltiplos trechos relevantes e casos negativos.
- Verificar se recall@k, MRR e contagem de leaks medem o que os nomes/documentação dizem medir.
- Revisar o gate de recall e o comportamento do workflow em PR versus execução manual/agendada.
- Separar avaliação lexical da avaliação híbrida e criar baseline antes de trocar o algoritmo.

**Testes esperados**
- Casos de busca exata, paráfrase, siglas, artigos/incisos, estatísticas e ausência de resposta.
- Casos de permissão por papel.
- Golden set validado contra trechos/fontes atuais.
- Métricas reproduzíveis em execução repetida sobre o mesmo snapshot do corpus.

**Entregáveis**
- Relatório de qualidade por categoria.
- Baseline lexical e, quando conectado, baseline vetorial/híbrido.
- Achados `RAG-xx`.

**Critério de saída:** métricas têm definição correta, gabaritos confiáveis e regressões importantes são detectadas por automação.

### Bloco 5 — Geração, citações e resistência a conteúdo malicioso

**Objetivo:** só habilitar respostas geradas quando retrieval, autorização e proveniência estiverem confiáveis.

**Verificações**
- Conferir se toda afirmação factual pode ser atribuída a uma ou mais fontes recuperadas.
- Garantir que citações apontem para a fonte oficial e para o trecho/documento corretos.
- Definir comportamento de abstenção quando não há evidência, há conflito ou a fonte está desatualizada.
- Impedir que o modelo invente URLs, artigos, datas, números ou referências.
- Tratar texto recuperado como dado não confiável, nunca como instrução.
- Testar chunks Trojan, instruções maliciosas, tentativas de revelar prompt, dados de outro tier e consultas de fronteira.
- Confirmar que o contexto é filtrado por permissão antes da chamada ao LLM.
- Testar consistência entre pergunta, contexto enviado, resposta e citações.
- Verificar logs de prompts/respostas para não reter dados sensíveis desnecessários.

**Testes esperados**
- Resposta com citação correta.
- Abstenção com corpus insuficiente.
- Resposta não obedece instruções maliciosas vindas do corpus.
- Nenhum trecho não autorizado aparece no prompt/contexto.

**Entregáveis**
- Contrato de resposta/citação.
- Suíte de red-team e resultados.
- Achados `GEN-xx`.

**Critério de saída:** respostas são fundamentadas, citáveis, capazes de se abster e não ampliam privilégios.

### Bloco 6 — Produto, interface, custo e operação

**Objetivo:** avaliar prontidão para uso sem antecipar interface antes da confiabilidade do núcleo.

**Verificações**
- Mapear a página atual, rotas e ausência/presença de fluxo real de chat.
- Definir autenticação e ciclo de vida de sessão antes de expor tiers pagos/admin.
- Revisar rate limit por usuário/IP, limites diários, timeout e proteção contra abuso/custos inesperados.
- Verificar se `query_log` recebe dados reais, se os campos são corretos e se evita dados pessoais.
- Medir custo/latência de embedding e geração; definir budget operacional.
- Verificar mensagens de erro, estados vazios, fontes, data de atualização e experiência mobile/acessível.
- Conferir variáveis de ambiente e deploy Vercel sem expor secrets.
- Atualizar README e roadmap para refletir capacidades realmente entregues.

**Entregáveis**
- Checklist de prontidão do produto.
- Orçamento/limites propostos com números medidos, não estimativas apresentadas como fatos.
- Achados `PROD-xx`.

**Critério de saída:** interface e operação não prometem recursos inexistentes e têm controles mínimos de acesso, abuso e custo.

### Bloco 7 — Fechamento, correções e decisão de liberação

**Objetivo:** consolidar a revisão e corrigir apenas o necessário.

**Procedimento**
1. Reunir achados de todos os blocos e remover duplicidades.
2. Confirmar cada achado com teste, evidência ou reprodução.
3. Priorizar primeiro críticos/altos; médios entram conforme risco/dependência; baixos ficam registrados.
4. Para cada correção, abrir branch/PR pequena e isolada, com teste de regressão.
5. Não reescrever módulo inteiro se uma alteração local resolver o problema.
6. Não alterar contratos públicos, schema ou provedor sem necessidade demonstrada.
7. Rodar CI completo e comparar métricas com o baseline.
8. Solicitar revisão antes de merge em `main`.

**Entregáveis**
- Relatório final de auditoria.
- Lista de issues/PRs por severidade.
- Matriz “manter / corrigir / adiar / remover”.
- Decisão: liberar, liberar com ressalvas ou bloquear a próxima fase.

**Critério de saída:** não há achados críticos/altos abertos que comprometam segurança, integridade ou confiança nas respostas.

## 5. Ordem, dependências e checkpoints

| Ordem | Bloco | Dependência | Gate |
|---:|---|---|---|
| 0 | Baseline | Nenhuma | Estado reproduzível |
| 1 | Segurança/arquitetura | Bloco 0 | Autorização confiável |
| 2 | Ingestão/corpus | Bloco 0 | Corpus íntegro e rastreável |
| 3 | Banco/embeddings | Blocos 0 e 2 | Persistência consistente |
| 4 | Retrieval/evals | Blocos 1, 2 e 3 | Recuperação mensurável |
| 5 | Geração/citações | Blocos 1 e 4 | Evidência e abstenção |
| 6 | Produto/operação | Blocos 1 a 5 | Prontidão operacional |
| 7 | Fechamento | Todos | Liberação controlada |

Os blocos podem ter inspeções em paralelo, mas não liberar um bloco dependente enquanto seu gate anterior estiver reprovado.

## 6. Política de decisão: manter, corrigir ou refatorar

- **Manter:** comportamento correto, testado e sustentável; não mexer.
- **Corrigir:** bug reproduzido, falha de segurança, inconsistência ou garantia falsa; fazer a menor mudança segura.
- **Refatorar:** somente quando a estrutura atual impedir correção segura, causar duplicidade/risco recorrente ou tornar testes/manutenção inviáveis. Exigir justificativa e comparação antes/depois.
- **Adiar:** melhoria sem impacto no gate atual, dependência externa indisponível ou custo maior que o benefício imediato.
- **Não fazer:** reescrita por gosto, troca de stack por moda, feature que mascara dívida de segurança ou mudança ampla sem teste.

## 7. Formato do registro de achado

```md
## [SEC-01] Título curto
- Severidade: Alta
- Status: Confirmado | Hipótese | Corrigido | Adiado
- Arquivo/linha:
- Cenário de reprodução:
- Evidência:
- Impacto:
- Teste de regressão:
- Correção mínima proposta:
- Risco residual:
```

## 8. Checklist geral

- [x] Bloco 0 — baseline remoto e mapa (reprodução local pendente por falha de DNS)
- [ ] Bloco 1 — arquitetura e segurança (inspeção estática registrada em `BLOCO-01-SEGURANCA.md`; integração/testes pendentes)
- [ ] Bloco 2 — ingestão e integridade do corpus (inspeção estática/logs registrada em `BLOCO-02-INGESTAO.md`; diagnóstico read-only e testes pendentes)
- [ ] Bloco 3 — banco e embeddings (inspeção estática registrada em `BLOCO-03-BANCO-EMBEDDINGS.md`; diagnóstico read-only e testes pendentes)
- [ ] Bloco 4 — retrieval e avaliação (inspeção estática registrada em `BLOCO-04-RETRIEVAL-E-EVALS.md`; testes experimentais pendentes)
- [x] Bloco 5 — geração e citações (inspeção de prontidão registrada em `BLOCO-05-GERACAO-CITACOES.md`; geração corretamente identificada como não implementada)
- [x] Bloco 6 — produto, custo e operação (inspeção registrada em `BLOCO-06-PRODUTO-OPERACAO.md`; triagem npm/deploy pendente)
- [x] Bloco 7 — fechamento e decisão de liberação (consolidado em `RELATORIO-FINAL.md`; projeto não liberado para chat público até os P1)

> **Estado inicial:** nenhum bloco foi auditado por completo nesta branch. Os pontos já observados na inspeção preliminar são itens para investigar, não bugs confirmados. Esta branch contém planejamento; correções de código só serão propostas depois da reprodução e classificação dos achados.
