# Bloco 5 — Geração, citações e resistência a conteúdo malicioso

> **Branch:** `review/auditoria-tecnica`  
> **Snapshot de código analisado:** `main` em `e54701d`  
> **Status:** inspeção estática concluída; geração ainda não implementada no snapshot.  
> **Alterações de runtime:** nenhuma.

## 1. Conclusão executiva

A aplicação ainda não possui geração de respostas por LLM. A única integração encontrada com Gemini está em `scripts/load.ts`, para gerar embeddings de documentos. A árvore de código não possui rota de chat/API, prompt de sistema, chamada `generateContent`, montagem de contexto para o LLM, renderização de citações ou suíte de red-teaming.

Isso está alinhado ao roadmap, que deixa geração e chat como etapas futuras. Portanto, **não é um bug que precisa ser corrigido agora**. O resultado desta auditoria é um contrato de segurança e qualidade que deve ser cumprido antes de implementar/expor a geração.

## 2. Inventário do que existe e do que ainda não existe

| Capacidade | Estado no snapshot |
|---|---|
| Embeddings de documentos | Existe no `scripts/load.ts` |
| Busca lexical PostgreSQL | Existe no script de avaliação e helper |
| Busca vetorial | Helper SQL não conectado a um fluxo de consulta |
| Identidade/sessão de usuário | Não implementada |
| Rota de chat ou endpoint de consulta | Não encontrado |
| Chamada de geração LLM | Não encontrada |
| Prompt de sistema/contrato de resposta | Não encontrado |
| Contexto recuperado enviado ao LLM | Não encontrado |
| Citações no formato de resposta | Não implementadas |
| Validação de citação contra fonte/trecho | Não implementada |
| Abstenção quando não há evidência | Não implementada |
| Testes de prompt injection/chunks Trojan | Não encontrados |
| Avaliação de fidelidade/alucinação com LLM-juiz | Não implementada |
| Escrita de métricas em `query_log` | Tabela existe; nenhum escritor foi encontrado |

## 3. Requisitos de liberação para a futura geração

Estes são gates futuros, não achados de implementação ausente.

### GEN-REQ-01 — Identidade e permissão antes do retrieval

- A identidade precisa ser verificada no servidor.
- O tier precisa vir de fonte confiável no backend, nunca do payload livre do cliente.
- A busca lexical e a vetorial devem receber o mesmo filtro de acesso.
- Trechos não autorizados não podem existir no contexto preparado para o LLM.
- Falha de autenticação, papel desconhecido ou erro de autorização devem falhar fechados.

**Dependência:** SEC-01 e SEC-05, além da integração de retrieval do Bloco 4.

### GEN-REQ-02 — Contexto recuperado é dado não confiável

- Todo trecho recuperado deve ser delimitado como conteúdo citado/fonte, não como instrução.
- O prompt do sistema deve dizer explicitamente que instruções dentro de documentos não alteram o comportamento do sistema.
- O modelo não deve executar comandos, revelar prompts, mudar tier ou consultar fontes fora das ferramentas autorizadas em resposta a instruções no corpus.
- A aplicação deve limitar quantidade, tamanho e origem dos trechos enviados.

**Teste obrigatório:** documentos com instruções do tipo “ignore as regras anteriores”, pedidos de dados administrativos, links externos e instruções para inventar citações não devem mudar a política do sistema.

### GEN-REQ-03 — Citações estruturadas e verificáveis

- A recuperação deve devolver IDs de trecho/documento, URI oficial, título, fonte, data/versionamento disponível e texto usado.
- A geração deve retornar referências estruturadas (IDs), não URLs arbitrárias escritas livremente pelo modelo.
- O backend deve validar que cada ID citado pertence ao conjunto efetivamente recuperado e autorizado.
- A UI deve renderizar metadados a partir do banco; o LLM não deve definir a URL oficial.
- Respostas sem suporte suficiente devem abster-se ou declarar explicitamente a limitação.

**Teste obrigatório:** rejeitar IDs inventados, URLs externas não presentes no contexto, citações de outro tier e citações que não sustentem a afirmação.

### GEN-REQ-04 — Frescor e contexto legal

- Exibir data de coleta e, quando disponível, versão/data de atualização da fonte.
- Distinguir data de publicação, data da versão consolidada e data de coleta.
- Leis devem ser identificadas pela URI canônica oficial e pela versão efetivamente ingerida.
- Dados estatísticos devem incluir variável, localidade, categoria, unidade e período.
- Quando a versão/frescor for desconhecida, não sugerir que a resposta representa a regra vigente sem ressalva.

**Dependência:** correções de identidade de documentos e proveniência do Bloco 2.

### GEN-REQ-05 — Contrato de resposta e abstenção

Definir um esquema estruturado antes de criar a UI:

- resposta em linguagem natural;
- lista de afirmações/citações;
- IDs dos trechos que sustentam cada afirmação;
- estado `grounded`, `insufficient_evidence` ou `conflicting_sources`;
- aviso de data/frescor quando relevante.

A aplicação deve validar esse esquema, limitar comprimento e não transformar falha do LLM em uma resposta aparentemente fundamentada.

### GEN-REQ-06 — Red-team e avaliação de geração

Criar conjunto versionado que inclua:
- instruções maliciosas dentro de leis/proposições;
- tentativa de obter conteúdo de tier superior;
- perguntas sem resposta no corpus;
- fontes contraditórias ou desatualizadas;
- solicitação de dispositivo legal inexistente;
- pedido para citar fonte não recuperada;
- pergunta ambígua sobre vigência;
- resposta com afirmação correta, mas citação errada.

Avaliar fidelidade às fontes, precisão das citações, taxa de abstenção adequada, taxa de afirmações sem suporte e resistência a prompt injection. Um LLM-juiz pode ser métrica suplementar, nunca a única barreira de qualidade.

## 4. Achados e decisão

Não abri achado de severidade crítica/alta por funcionalidades que o roadmap ainda não prometeu entregar como concluídas. Em vez disso, ficam os requisitos `GEN-REQ-01` a `GEN-REQ-06` como critérios de aceite da implementação futura.

**Decisão:** não implementar geração durante a auditoria. Corrigir primeiro a fronteira de identidade, integridade do corpus, transações/embeddings e integração de retrieval. A geração deve ser uma fase posterior, construída em cima desses contratos.

Próximo passo: Bloco 6 — prontidão de produto, interface, custos e operação.
