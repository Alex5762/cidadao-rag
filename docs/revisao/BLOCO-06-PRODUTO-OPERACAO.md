# Bloco 6 — Produto, custos, interface e operação

> **Branch:** `review/auditoria-tecnica`  
> **Snapshot de código analisado:** `main` em `e54701d`  
> **Evidência operacional:** Actions run [46330478068](https://github.com/Alex5762/cidadao-rag/actions/runs/46330478068), job `corpus`.  
> **Status:** inspeção estática e leitura de logs concluídas; triagem detalhada de dependências e testes de deploy ainda pendentes.  
> **Alterações de runtime:** nenhuma.

## 1. Conclusão executiva

O snapshot atual é um esqueleto Next.js com uma página de apresentação do roadmap. Não há chat, autenticação, API de consulta, rate limit, limite de custo, logging de consultas, painel ou deploy automatizado confirmado na árvore de código. Isso está de acordo com o roadmap de produto ainda futuro, mas significa que o repositório não está pronto para uso público como assistente.

Foram encontrados dois itens operacionais que devem ser tratados antes de evoluir para produção:
1. GitHub Actions usa Node 20 no workflow, mas Node 20 já está em fim de vida e os runners atuais executam actions JavaScript com Node 24.
2. `npm ci` reportou 12 vulnerabilidades na árvore de dependências (4 moderadas, 5 altas e 3 críticas). O log consultado não contém o detalhamento de pacote/advisory; precisa de `npm audit` completo antes de decidir atualização.

## 2. Achados

### OPS-01 — Runtime Node 20 está fora de suporte

- **Severidade:** Alta — atualização de runtime necessária antes de operação contínua.
- **Status:** Confirmado pelo workflow e por fontes oficiais.
- **Evidências:**
  - `.github/workflows/ci.yml`, `eval.yml` e `ingest.yml` configuram `node-version: 20`.
  - O run 46330478068 usou Node `20.20.2` para instalar dependências e executar scripts.
  - A tabela oficial de versões do Node.js lista v20 como EOL desde 24/03/2026: [Node.js previous releases](https://nodejs.org/pt-br/about/previous-releases).
  - GitHub informou que Node 20 deixou de estar disponível como runtime de JavaScript Actions nos runners em 23/09/2026; actions atuais devem usar runtime Node 24: [GitHub Changelog — Node 20 no longer available](https://github.blog/changelog/2026-09-23-node-20-is-no-longer-available-in-github-actions/).
  - O próprio log do workflow mostra aviso de que `actions/checkout@v4`, `setup-node@v4` e `upload-artifact@v4` estão sendo forçados a Node 24.
- **Impacto:** runtime fora de suporte não recebe correções de segurança; também cria diferença entre ambiente de CI e ambiente suportado atual.
- **Correção mínima recomendada:** testar a aplicação com uma versão LTS suportada (Node 24 é o caminho conservador para compatibilidade com actions que já executam Node 24; avaliar Node 26 depois de validar Next.js/stack). Atualizar `node-version` e versões das actions para releases compatíveis com Node 24, mantendo os testes/build como gate.
- **Teste de regressão exigido:** `npm ci`, lint, typecheck, testes, build, ingestão isolada e avaliação em runner com a nova versão.
- **Risco residual:** não assumir compatibilidade só pelo sucesso de instalação; validar build Next.js, cliente pg, tsx e scripts de workflow.

### OPS-02 — Instalação reporta vulnerabilidades de dependências

- **Severidade:** Alta — triagem obrigatória antes do deploy público.
- **Status:** resumo confirmado; advisories e caminhos transitivos ainda não inspecionados.
- **Evidências:**
  - No `npm ci` do run 46330478068, npm auditou 444 pacotes e reportou **12 vulnerabilidades: 4 moderadas, 5 altas e 3 críticas**.
  - O mesmo log mostra avisos de pacotes deprecated, incluindo `eslint@8.57.1`, `inflight@1.0.6`, `rimraf@3.0.2` e versões antigas de `glob`.
  - `package.json` fixa Next.js `14.2.35`, React `18.3.1`, TypeScript `5.5.4`, ESLint `8.57.1` e Vitest `2.1.8`.
- **Impacto:** não é seguro concluir que a árvore é vulnerável em runtime sem ler cada advisory, mas três críticas e cinco altas justificam bloquear o deploy público até triagem.
- **Correção mínima recomendada:** executar `npm audit --json` com a mesma versão de `package-lock.json`; classificar cada advisory por pacote direto/transitivo, alcance em build/runtime/dev e versão corrigida; atualizar somente pacotes afetados em mudanças pequenas. Não executar `npm audit fix --force` às cegas, pois pode introduzir breaking changes.
- **Teste de regressão exigido:** CI completo, build, testes e repetição de `npm audit` após cada lote de atualização.
- **Risco residual:** uma correção de pacote pode exigir atualização maior de Next/React e revisão de compatibilidade; planejar separadamente.

### OPS-03 — Branch principal sem proteção/required checks

- **Severidade:** Alta — governança de integração.
- **Status:** confirmado no Bloco 0.
- **Evidências:** a branch `main` foi consultada como `protected: false`, sem required status checks habilitados. O workflow de Eval também é report-only em PR (RAG-06).
- **Impacto:** CI verde não é condição técnica obrigatória para integrar; a promessa de “merge bloqueado por regressão” não está aplicada.
- **Correção mínima recomendada:** depois de estabilizar os checks, configurar proteção da `main` exigindo CI e checks determinísticos de qualidade; não tornar avaliação que depende do Neon o único gate obrigatório enquanto ela não for baseada em snapshot fixo.
- **Teste de regressão exigido:** PR com check obrigatório falhando não pode ser integrado pela operação normal.
- **Risco residual:** confirmar as regras de proteção após salvar; testar com um PR de demonstração seguro.

### OPS-04 — Produto atual é página de roadmap, não aplicação de consulta

- **Severidade:** Média — escopo/produto; não é falha inesperada dado o roadmap.
- **Status:** confirmado por inspeção estática.
- **Evidências:**
  - `src/app/page.tsx` renderiza título, texto e fases do roadmap.
  - A árvore não contém `app/api`, componentes de chat, telas de login ou rotas administrativas.
  - A página ainda marca Fases 2–5 como pendentes, embora código de ingestão e eval tenha avançado; README também mostra status antigo.
- **Impacto:** alguém que abra o site não pode executar perguntas nem validar a experiência real de RAG; o estado visível diverge do estado técnico documentado.
- **Correção mínima recomendada:** depois da auditoria, atualizar a descrição pública do estágio real. Não construir chat só para ocultar os bloqueios de segurança/dados encontrados.
- **Teste de regressão exigido:** README e homepage descrevem exatamente capacidades entregues, não o roadmap pretendido.

### OPS-05 — Não existem controles de custo/abuso para consultas porque não há endpoint

- **Severidade:** Alta antes da exposição pública; não é bug de runtime atual.
- **Status:** ausência confirmada no snapshot.
- **Evidências:**
  - Nenhuma rota de geração/consulta foi encontrada.
  - Não foram encontrados rate limit, quota por usuário/IP, limite de contexto, timeout de geração ou cost cap.
  - A tabela `query_log` existe em `db/schema.sql`, mas nenhuma função grava nela.
- **Impacto:** quando o chat for implementado sem esses controles, abuso ou prompts longos podem gerar custo e latência não controlados.
- **Correção mínima recomendada:** antes do deploy público, incluir limites por usuário/sessão, budget de tokens/contexto, timeout, limite de chamadas, tratamento de 429 e telemetria real. Escrever em `query_log` sem registrar prompts completos ou dados pessoais desnecessários.
- **Teste de regressão exigido:** usuário acima do limite é bloqueado antes de chamar o LLM; custo/latência/tokens são registrados; erro do provedor não é contado como resposta bem-sucedida.
- **Risco residual:** os limites devem ser derivados de custo real medido e de eventual plano free/pago, não de valores arbitrários.

### OPS-06 — Cobertura de testes de produto e operação ainda não existe

- **Severidade:** Média — dependência para evolução da UI/API.
- **Status:** ausência confirmada por árvore/configuração consultadas.
- **Evidências:**
  - Vitest inclui `src/**/*.test.ts`, cobrindo lógica pura.
  - Não foram encontrados testes de browser, e2e, API, autenticação, rate limiting ou acessibilidade.
- **Impacto:** quando rotas e UI forem introduzidas, os testes unitários atuais não validarão sessão, navegação, citação clicável, uso mobile, erros de API ou limites operacionais.
- **Correção mínima recomendada:** adicionar testes de integração para API/auth e um pequeno fluxo e2e crítico quando o produto começar; manter a suíte pura existente.
- **Teste de regressão exigido:** fluxo autenticado/visitante, pergunta com citações, abstenção, erro do provedor e limite de uso.

## 3. Prioridade operacional antes de produto público

1. Identificar e corrigir as 12 vulnerabilidades do npm com revisão de impacto.
2. Atualizar CI para runtime suportado e actions compatíveis.
3. Proteger a `main` com required checks.
4. Concluir segurança, integridade do corpus, transações e retrieval antes de implementar chat.
5. Definir autenticação, quotas, cost cap, logs mínimos e política de retenção antes de expor endpoint de geração.

## 4. Decisão do Bloco 6

**Inspeção estática concluída.** A UI simples é coerente com a fase atual, mas o projeto não deve ser descrito como produto pronto para usuários. Node 20 EOL e vulnerabilidades reportadas pelo npm são as prioridades operacionais. A ausência de rate limit/cost cap é condição de liberação futura, não necessidade para a página estática atual.

Nenhuma dependência, workflow ou configuração de produção foi alterada. Próximo passo: Bloco 7 — consolidar achados, prioridades e decisão de liberação.
