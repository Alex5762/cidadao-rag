# Relatório consolidado — Auditoria técnica do Cidadão RAG

> **Branch da auditoria:** `review/auditoria-tecnica`  
> **Base examinada:** `main` no commit `e54701d0f4e88a5a2f7f2aac377c454b144a4deb`  
> **Escopo:** revisão estática de código/configuração, documentação, histórico de Actions e logs de uma ingestão.  
> **Data:** 29/11/2026 (America/Sao_Paulo).  
> **Decisão:** **não liberar chat público ainda**; preservar arquitetura e corrigir pontos específicos.

## 1. Resumo executivo

O Cidadão RAG tem uma base técnica promissora e não precisa ser reescrito. Já existem coleta de fontes, parser de legislação, persistência no Neon, embeddings Gemini, busca lexical e avaliação automatizada.

O principal problema não é falta de tecnologia: são garantias operacionais e de integridade que ainda não estão conectadas ou não são cumpridas pelo pipeline.

A evidência mais forte veio do log da ingestão [46330478068](https://github.com/Alex5762/cidadao-rag/actions/runs/46330478068): o IBGE falhou, a ingestão encerrou como parcial, mas o workflow ainda executou a carga no Neon. A mesma execução terminou com 2.544 trechos, mas somente 100 com embedding. Também observamos que o código não reconcilia trechos removidos e que dois documentos IBGE de variáveis diferentes podem receber a mesma URI de identidade.

Na busca, o baseline lexical existe, mas a busca vetorial/RRF ainda não compõe um fluxo real. A métrica chamada `recall@k` é, na prática, a proporção de perguntas com pelo menos um hit. O gate não bloqueia PRs hoje.

A aplicação ainda é uma página de roadmap, sem endpoint de chat nem autenticação. Isso é coerente com o estágio declarado; portanto, não recomendamos construir a interface antes de resolver a integridade e a autorização.

**Não houve alteração de código de runtime, banco Neon, secrets ou workflows durante a auditoria.** A branch contém apenas documentação.

## 2. Decisão de prontidão

| Área | Estado | Decisão |
|---|---|---|
| Arquitetura inicial / stack | Base utilizável | Manter |
| CI lint/typecheck/test/build | Verde em execuções observadas | Manter e atualizar runtime |
| Ingestão | Funciona, mas aceita carga parcial | Corrigir antes de confiar em corpus atualizado |
| Parser legal | Tem testes, mas aceita parse incompleto | Corrigir validação de completude pontualmente |
| Persistência | Upsert incremental, sem reconciliação/atomicidade documental | Corrigir antes de considerar corpus íntegro |
| Embeddings | Retomáveis, mas status verde pode ter vetores pendentes | Corrigir status/fingerprint/validação |
| Busca lexical | Existe e serve como baseline | Manter; corrigir métricas/edge cases |
| Busca híbrida/RRF | Helpers isolados, não integrados | Implementar somente após cobertura vetorial |
| RBAC | Lógica pura, sem identidade autenticada | Bloqueia exposição de consulta/chat |
| Geração/citações | Ainda não implementada | Não antecipar |
| Produto público | Página estática, sem auth/limites | Não liberar chat ainda |

## 3. Priorização consolidada

### P1 — Bloqueios antes de confiar no corpus ou abrir consultas públicas

| ID | Tema | Evidência / consequência | Ação mínima |
|---|---|---|---|
| DATA-01 | Carga após ingestão parcial | Código 2 ainda permite chamar loader; reproduzido no run 46330478068 | Permitir carga apenas com ingestão completa |
| DATA-02 | Trechos antigos permanecem | Loader não reconcilia ordinais ausentes quando documento encolhe | Reconciliação segura por documento validado |
| DATA-05 | Colisão de identidade IBGE | Variáveis distintas no mesmo período geram a mesma `uriOficial` | Identidade única por agregado + variável + período |
| DB-01 | Persistência sem transação documental | Falha no meio pode deixar documento parcialmente gravado | Transação curta por documento |
| DB-02 | Sucesso com embeddings pendentes | Rate limit/budget termina em código 0; run mostrou 100/2.544 vetores | Status explícito complete/partial e gate vetorial |
| SEC-01 | RBAC sem identidade autenticada | Tier não é derivado de sessão no servidor; sem rota atual | Identidade confiável antes de implementar chat |
| SEC-02 | Fallback PostgreSQL sem TLS | Scripts tentam `ssl: false` após falha de validação | Remover downgrade; manter TLS validado |
| RAG-05 | Threshold `NaN` | `--min-recall=abc` pode passar pela comparação | Validar threshold e topK antes do eval |
| RAG-06 | Eval não bloqueia merge | `continue-on-error` em PR e main sem proteção | Check determinístico obrigatório + branch protection |
| OPS-01 | Node 20 EOL | Workflow declara Node 20; runtime fora de suporte | Migrar CI para LTS suportado e actions atuais |
| OPS-02 | Dependências vulneráveis | `npm ci` reportou 12 vulnerabilidades (3 críticas) | Triagem `npm audit --json`; corrigir por pacote |

### P2 — Confiabilidade e comunicação das métricas

| ID | Tema | Ação mínima |
|---|---|---|
| SEC-05 | Tier aceita nomes herdados do Object.prototype | Usar validação de chave própria e testes negativos |
| DATA-03 | Lei parcialmente parseada aceita como válida | Critério de completude por documento e fixtures reais |
| DATA-04 | Hash só considera texto, não tier | Sincronizar metadados mesmo quando texto não muda |
| SEC-03 | .gitignore incompleto para variantes de .env | Cobrir nomes reais sem ignorar .env.example |
| SEC-04 | Workflows sem permissões explícitas | Declarar permissões mínimas; logs atuais mostraram token read-only |
| DB-03 | Embedding sem fingerprint de modelo/configuração | Persistir modelo/task type e usar fingerprint na retomada |
| DB-04 | Sem migrations versionadas | Introduzir migrations sem reset/reescrita do banco |
| DB-05 | Vetores validados apenas no cast do banco | Validar dimensão e valores finitos por lote |
| RAG-01 | ts_rank descrito como BM25 | Documentar como PostgreSQL FTS/ts_rank |
| RAG-02 | recall@k mede Hit Rate@k | Renomear ou definir conjunto completo de relevantes |
| RAG-04 | Números curtos de artigo são descartados | Preservar referência legal como token estruturado |
| RAG-07 | Golden da caderneta contradiz docs de estado | Validar dispositivo na fonte oficial e corrigir o gabarito |
| RAG-08 | Eval depende de Neon mutável | Avaliar snapshot versionado e imutável |

### P3 — Critérios de implementação futura

- **GEN-REQ-01 a GEN-REQ-06:** identidade server-side, prompt injection, citações estruturadas, frescor da fonte, abstenção e red-team.
- **OPS-05:** rate limit, quotas, cost cap, timeouts e telemetria antes de abrir endpoint de LLM.
- **OPS-06:** testes de integração/API/e2e e acessibilidade ao introduzir UI real.

## 4. Ordem recomendada de correção

Não fazer uma reescrita geral. Dividir correções em PRs pequenos, cada um com teste de regressão:

1. **Hardening de segurança e CI:** validação de tier; remover TLS sem validação; atualizar Node/actions; triagem do npm audit; proteger main.
2. **Integridade da ingestão:** carga apenas se todas as fontes passam; corrigir URI de identidade IBGE; critérios de completude por lei/documento.
3. **Reconciliação/persistência:** transação por documento validado; desativar/remover trechos que saíram da fonte sem afetar fontes não consultadas; teste de rollback.
4. **Embeddings:** status partial/complete, fingerprint do modelo e validação de vetores; migrations versionadas somente quando necessárias.
5. **Retrieval/eval:** corrigir métrica, gabarito e validação do threshold; cobrir consultas legais curtas; criar snapshot determinístico e check obrigatório.
6. **Depois disso:** integrar query embeddings + busca vetorial + RRF e provar ganho sobre baseline lexical.
7. **Só então:** autenticação, geração, citações, red-team, limites de custo e UI.

## 5. Validações ainda pendentes

A auditoria documental não substitui estes testes:

- [ ] Reproduzir localmente `npm ci`, lint, typecheck, testes e build. A tentativa de clone neste ambiente falhou por DNS.
- [ ] Executar `npm audit --json` para identificar os 12 advisories e seus caminhos.
- [ ] Consultar o Neon somente com SELECT para contar documentos, ordinais e embeddings por URI; não executar limpeza.
- [ ] Reproduzir em banco isolado falhas no meio da carga e confirmar rollback.
- [ ] Validar cobertura/contagem das seis leis contra fixtures e fonte oficial.
- [ ] Validar o golden da caderneta contra legislação oficial.
- [ ] Reexecutar avaliação sobre snapshot fixo e comparar resultados.

Nenhum dado do Neon foi consultado diretamente nesta auditoria, nenhum DELETE/UPDATE foi executado e nenhum secret foi lido.

## 6. Critério para liberar o chat público

O chat só deve ser liberado quando:
- identidade e permissão forem verificadas no servidor;
- nenhuma carga parcial puder substituir corpus válido;
- documentos e trechos forem reconciliados de forma atômica;
- citações puderem ser validadas contra trechos recuperados e autorizados;
- busca híbrida estiver de fato implementada e avaliada (ou a interface comunicar claramente que usa apenas lexical);
- avaliação e CI forem reproduzíveis e obrigatórios;
- dependências críticas/altas estiverem triadas e corrigidas;
- Node/actions estiverem em versões suportadas;
- rate limit, custo máximo, timeout e logs estiverem definidos.

## 7. Resultado final

**Conclusão técnica:** manter a arquitetura e evoluir por correções localizadas. Não há evidência que justifique reescrever o Cidadão RAG inteiro. Há, sim, problemas concretos de integridade e de garantia de qualidade que precisam ser tratados antes da próxima fase de produto.

**Estado da auditoria:** inspeção estática dos blocos 0–6 documentada; Bloco 7 consolidado. Validação local e de banco ainda pendente. Branch `main` preservada.
