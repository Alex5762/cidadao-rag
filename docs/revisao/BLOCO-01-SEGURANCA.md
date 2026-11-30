# Bloco 1 — Arquitetura, identidade e segurança

> **Branch:** `review/auditoria-tecnica`  
> **Snapshot de código analisado:** `main` em `e54701d`  
> **Tipo de auditoria desta etapa:** inspeção estática do repositório, buscas de referências e leitura de workflows.  
> **Status:** inspeção estática concluída; testes de integração e validação local pendentes.  
> **Alterações de runtime:** nenhuma.

## 1. Conclusão executiva

O repositório contém funções de domínio para ordenar tiers e filtrar trechos, além de SQL helpers que recebem uma allowlist de tiers. Porém, no snapshot analisado, não foi encontrado fluxo de autenticação, sessão, middleware, API route ou serviço de aplicação que derive o tier do usuário autenticado e aplique esse tier antes da recuperação.

Assim, a afirmação de que o RBAC já protege usuários na recuperação é **mais ampla que o comportamento atualmente conectado**. A lógica de RBAC existe e é testada isoladamente; a integração com uma identidade autenticada ainda não existe no código versionado consultado.

Isso não representa, por si só, uma exploração ativa de um endpoint público: a árvore atual não contém endpoint de consulta/chat que exponha o retrieval. É, contudo, um **bloqueador de segurança antes de expor consultas e conteúdo por usuário**.

Também foi confirmado que os scripts de carga e avaliação tentam uma segunda conexão PostgreSQL com TLS desativado caso a tentativa com validação de certificado falhe. Não houve tentativa de conexão remota durante a auditoria.

## 2. Achados

### SEC-01 — RBAC ainda não está conectado a uma identidade autenticada

- **Severidade:** Alta — bloqueador antes da implementação/exposição de chat ou consulta autenticada.
- **Status:** Gap confirmado por inspeção estática.
- **Evidências:**
  - A árvore de `src/app` contém somente `page.tsx`, `layout.tsx` e `globals.css`; não há `src/app/api`, `middleware.ts` ou rota de autenticação no snapshot.
  - `package.json` não declara dependência de autenticação/sessão.
  - `src/lib/permissions.ts` define `tierRank`, `canView`, `filterVisible` e `buildVisibilityClause`; `buildVisibilityClause` aparece nos testes e na própria declaração, mas não está conectada a uma rota/serviço de consulta.
  - `src/lib/retrieval.ts` recebe `allowedTiers: string[]` em `lexicalSearchSql` (linha 40) e `vectorSearchSql` (linha 54). A validação confirma que os nomes existem, mas não prova que a lista deriva de uma sessão autenticada.
  - A chamada encontrada a `lexicalSearchSql` está em `scripts/eval-retrieval.ts` (script de avaliação), com papel vindo de cada caso do golden set.
- **Impacto:** quando o chat for implementado, aceitar tier enviado pelo cliente ou uma allowlist decidida sem identidade confiável pode permitir que alguém peça conteúdo `assinante` ou `admin`.
- **Limite da conclusão:** não foi identificado endpoint público atual que aceite um papel fornecido pelo usuário e retorne trechos. Portanto, este achado é uma lacuna de integração e uma condição de liberação, não evidência de vazamento já explorável.
- **Correção mínima futura:** antes de criar a rota de chat, definir a fonte de identidade; validar sessão no servidor; mapear a identidade para um papel/tier em fonte controlada pelo servidor; derivar a allowlist exclusivamente desse papel; rejeitar sessão ausente, inválida ou papel desconhecido; aplicar o filtro na própria consulta que recupera contexto.
- **Teste de regressão exigido:** usuário visitante não recupera trechos de assinante/admin; assinante não recupera admin; usuário sem sessão e papel desconhecido falham fechados; tentativa de enviar `tier=admin` pelo cliente não altera o papel efetivo.
- **Risco residual:** ainda será necessário decidir se a classificação `assinante` realmente representa direito comercial/de acesso ou se é apenas uma categoria de demonstração do corpus.

### SEC-02 — Fallback de conexão PostgreSQL desativa TLS

- **Severidade:** Média — corrigir antes de uso operacional em ambiente que possa aceitar conexões PostgreSQL sem TLS.
- **Status:** Configuração confirmada; exploração/negociação efetiva não testada.
- **Evidências:**
  - `scripts/load.ts`, linhas 35–39: tenta `{ rejectUnauthorized: true }` e, em seguida, `false`.
  - `scripts/eval-retrieval.ts`, função `connect` (linhas a confirmar em revisão local): repete a lista `[{ rejectUnauthorized: true }, false]`.
- **Impacto:** `ssl: false` permite uma tentativa sem TLS. Se o endpoint remoto aceitar essa conexão, tráfego e credenciais de banco podem transitar sem criptografia. Se o servidor exigir SSL, a tentativa falhará; isso não foi verificado aqui.
- **Correção mínima futura:** remover o fallback sem TLS. Manter conexão criptografada com validação de certificado e resolver corretamente a cadeia/CA se houver problema de confiança; não contornar validação para fazer a conexão passar.
- **Teste de regressão exigido:** teste/configuração que assegure que nenhum caminho de conexão inicia cliente PostgreSQL com `ssl: false`; conferir em ambiente de teste que falha de certificado resulta em falha fechada.
- **Risco residual:** conferir opções e exigências TLS do provedor Neon no ambiente real, sem exibir URLs ou credenciais.

### SEC-03 — Padrões do .gitignore não cobrem todos os nomes comuns de arquivos de ambiente

- **Severidade:** Baixa a média — prevenção de exposição acidental de secrets.
- **Status:** Padrão confirmado; nenhum arquivo de ambiente exposto foi encontrado na árvore consultada.
- **Evidências:**
  - `.gitignore`, linhas 7–10, ignora `.env` e `.env*.local`, mas não ignora explicitamente arquivos como `.env.production`, `.env.development` ou `.env.test`.
  - Nenhum arquivo `.env*` apareceu na árvore versionada analisada.
- **Impacto:** um arquivo local de ambiente com segredo e nome fora dos padrões ignorados pode ser adicionado acidentalmente ao Git.
- **Correção mínima futura:** ampliar os padrões para cobrir arquivos de ambiente reais, mantendo um exemplo seguro e sem segredos (`.env.example`) versionável. Antes de mudar, confirmar quais nomes o projeto precisa suportar.
- **Teste de regressão exigido:** conferir com `git check-ignore` os nomes previstos e confirmar que `.env.example` continua versionável.
- **Risco residual:** .gitignore não substitui revisão de arquivos staged, secret scanning e rotação imediata caso um segredo seja publicado.

### SEC-04 — Workflows não declaram permissões mínimas explícitas do GITHUB_TOKEN

- **Severidade:** Baixa — hardening de cadeia de CI.
- **Status:** Configuração confirmada; permissões efetivas dependem das configurações do repositório/organização.
- **Evidências:**
  - `.github/workflows/ci.yml`, `eval.yml` e `ingest.yml` não declaram bloco `permissions:` no nível do workflow/job.
- **Impacto:** o conjunto de permissões do token fica dependente dos defaults externos, em vez de ser documentado e limitado por workflow. Os workflows consultados não precisam escrever no repositório para executar os passos observados.
- **Correção mínima futura:** definir explicitamente permissões mínimas (por exemplo, `contents: read` onde aplicável) e conceder outras somente se uma etapa realmente precisar.
- **Teste de regressão exigido:** conferir que CI/Eval/Ingest continuam funcionando com permissões mínimas.
- **Risco residual:** confirmar se algum workflow de futuro precisa publicar releases, comentar PRs ou atualizar arquivos antes de adicionar permissões de escrita.


### SEC-05 — Validação de tier aceita chaves herdadas de Object.prototype

- **Severidade:** Média — falha no contrato de validação fail-closed; sem evidência de escalada de privilégio.
- **Status:** Comportamento reproduzido em JavaScript e confirmado pela forma de acesso no código.
- **Evidências:**
  - `src/lib/permissions.ts`, linhas 1–13: `TIER_RANK` é um objeto literal e `tierRank` consulta `TIER_RANK[tier]`, considerando inválida somente a chave cujo resultado é `undefined`.
  - `src/lib/retrieval.ts`, linhas 3–15: `tierRankOf` repete o padrão.
  - Em objetos JavaScript comuns, propriedades herdadas como `constructor`, `toString`, `valueOf` e `__proto__` são encontradas nessa consulta, mesmo não sendo tiers declarados. O comportamento foi reproduzido com Node usando o mesmo formato de objeto.
- **Impacto:** entradas que não são tiers válidos podem passar pela etapa de validação. Na lógica de comparação, os valores herdados não se comportam como números; o caminho pode negar todos os trechos ou gerar `tier IN ()` em `buildVisibilityClause`, causando consulta inválida. Não foi demonstrado acesso indevido a conteúdo.
- **Correção mínima futura:** validar presença de chave própria usando `Object.hasOwn(TIER_RANK, tier)` antes de retornar o rank, ou usar estrutura sem protótipo/Map. Repetir a mesma regra em `permissions.ts` e `retrieval.ts`, idealmente evitando a duplicação da tabela de tiers.
- **Teste de regressão exigido:** `constructor`, `toString`, `valueOf`, `__proto__` e qualquer tier desconhecido devem lançar erro; somente `visitante`, `assinante` e `admin` devem ser aceitos.
- **Risco residual:** até a correção, não usar valores de tier fornecidos por cliente nem assumir que qualquer valor não rejeitado já foi autenticado.

## 3. Testes unitários existentes e limite de cobertura

Os testes de `permissions.ts` cobrem:
- ordenação visitante < assinante < admin;
- rejeição de tiers desconhecidos;
- resultado de `canView` por tier;
- comportamento do filtro em memória;
- strings produzidas por `buildVisibilityClause`.

Os testes de `retrieval.ts` cobrem a construção de query lexical e funções de métricas/filtragem. Isso é útil para a lógica pura, mas não substitui testes de integração que provem que:
1. a identidade é autenticada;
2. o papel é obtido no servidor, e não no payload do cliente;
3. o filtro de visibilidade é aplicado na consulta PostgreSQL efetivamente executada;
4. os trechos não autorizados não entram no contexto enviado ao futuro LLM.

Nenhum teste de integração autenticada foi encontrado no snapshot atual.

## 4. Decisão por achado

| ID | Decisão | Pode seguir sem correção agora? |
|---|---|---|
| SEC-01 | Manter as funções puras; implementar a integração quando o fluxo de identidade/chat for desenhado | Sim, enquanto não houver endpoint de consulta pública; bloqueia a exposição do chat |
| SEC-02 | Corrigir antes de uso operacional que dependa de conexão TLS segura | Não liberar conexão de produção sem confirmar política TLS |
| SEC-03 | Ajuste pequeno de hardening, sem urgência de reescrita | Sim, nenhum segredo publicado foi identificado |
| SEC-04 | Hardening do CI com permissões mínimas | Sim, mas deve ser feito antes de ampliar automações de escrita |

## 5. Não fazer nesta etapa

- Não adicionar autenticação sem antes definir requisitos de usuário, sessão e significado comercial dos tiers.
- Não implementar login, pagamentos ou painel admin como parte desta auditoria.
- Não substituir `permissions.ts` ou `retrieval.ts`; a lógica pura existente pode ser preservada.
- Não alterar TLS automaticamente sem validar o ambiente de execução e o provedor; a regra de destino, porém, é não fazer downgrade para plaintext.
- Não alterar secrets, banco remoto ou permissões de produção nesta etapa.

## 6. Próximos passos

1. Validar o detalhe das conexões TLS com um teste local/ambiente seguro e preparar remoção do fallback sem criptografia.
2. Confirmar a semântica dos tiers e o desenho mínimo de identidade antes da Fase 4 (geração).
3. Na revisão de infraestrutura, avaliar proteção de branch e permissões explícitas dos workflows.
4. Seguir para o Bloco 2 (ingestão e integridade do corpus) depois de registrar este relatório.

**Conclusão:** a lógica de RBAC existente não precisa ser reescrita. O que falta é conectá-la a uma identidade confiável quando existir uma rota de consulta. O fallback sem TLS e a configuração do CI são melhorias de segurança pontuais; nenhuma alteração de runtime foi feita nesta rodada.
