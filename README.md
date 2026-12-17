<div align="center">

# Cidadão RAG

**Recuperação de informações públicas brasileiras com controle de acesso na busca e avaliação reproduzível.**

[![CI](https://github.com/Alex5762/cidadao-rag/actions/workflows/ci.yml/badge.svg)](https://github.com/Alex5762/cidadao-rag/actions/workflows/ci.yml)
![Node.js](https://img.shields.io/badge/Node.js-26-2F6F45?logo=node.js&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-111111?logo=next.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-pgvector-4169E1?logo=postgresql&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-879B82.svg)](LICENSE)

</div>

---

## Visão geral

O **Cidadão RAG** é um projeto experimental de recuperação de informações em fontes públicas brasileiras. A proposta é construir uma base técnica para consultar legislação, proposições legislativas e indicadores públicos sem tratar a resposta de um modelo de IA como uma caixa-preta confiável.

O foco atual está na engenharia que sustenta uma aplicação desse tipo:

- **Permissões na recuperação:** o nível de acesso limita quais trechos podem ser recuperados.
- **Ingestão rastreável:** fontes diferentes são normalizadas em um corpus que pode ser processado novamente.
- **Avaliação reproduzível:** um conjunto de perguntas de referência mede recall, posição dos resultados e vazamentos de nível de acesso.
- **Operação controlada:** migrations verificáveis e cargas no banco protegidas por etapas explícitas.

> **Estado do produto:** a fundação de ingestão, recuperação lexical, avaliação e persistência está em desenvolvimento. Uma experiência completa de chat com geração de respostas e citações obrigatórias ainda não está disponível.

## Fontes de dados

| Fonte | Conteúdo coletado | Tratamento no projeto |
| --- | --- | --- |
| Planalto | Textos de leis consolidadas | Extração de artigos e normalização |
| Câmara dos Deputados | Proposições legislativas recentes | Ementas e metadados; proposições em tramitação são classificadas no nível de acesso definido pelo projeto |
| IBGE | Séries da API de agregados | Normalização de observações e períodos |

A ingestão possui tentativas com timeout e estratégias de fallback para lidar com indisponibilidade ou mudanças nas respostas das fontes. Uma execução parcial é identificada; ela não deve ser confundida com uma coleta integral bem-sucedida.

## Funcionalidades e engenharia implementadas

### Ingestão e preparação de dados

- Conectores para Planalto, Câmara e IBGE.
- Normalização de documentos e seções para um formato comum.
- Geração de corpus em JSONL.
- Processamento incremental com identificação por hash de conteúdo.
- Geração de embeddings em lotes retomáveis, respeitando limites de execução.

### Recuperação e controle de acesso

O domínio de permissões trabalha com três níveis:

| Nível | Visibilidade |
| --- | --- |
| `visitante` | Conteúdo público |
| `assinante` | Conteúdo público e conteúdo de assinante |
| `admin` | Todos os níveis |

O filtro de visibilidade é aplicado na consulta de recuperação, antes que os trechos sejam entregues à camada que futuramente fará a geração. A função de validação de um nível, isoladamente, **não autentica o usuário**: a origem do papel precisa ser confiável e validada no servidor.

### Avaliação da busca

A avaliação atual utiliza uma baseline lexical e o arquivo versionado [`eval/golden.jsonl`](eval/golden.jsonl).

As métricas acompanhadas são:

- **Recall@K:** proporção dos casos em que o resultado esperado aparece entre os primeiros K itens.
- **MRR:** posição recíproca média do primeiro resultado relevante.
- **Tier leaks:** quantidade de trechos retornados acima do nível de acesso permitido.

O workflow de avaliação tem dois comportamentos distintos:

- **Pull request:** a avaliação de recall é informativa (*report-only*) e não bloqueia o merge.
- **Execução manual:** aplica o limite configurado de recall e falha se houver vazamento de nível de acesso.

O workflow não configura uma execução noturna própria. Portanto, um resultado de PR não deve ser apresentado como aprovação de um gate rígido de recall.

### Banco de dados e migrations

- PostgreSQL com suporte a pgvector.
- Migrations numeradas e versionadas.
- Registro de versão e checksum SHA-256.
- Aplicação transacional e advisory lock.
- Verificação de integridade e idempotência no CI, usando banco PostgreSQL descartável.

## Arquitetura atual

O diagrama abaixo representa os fluxos existentes no repositório. Ingestão, avaliação e carga no banco são processos separados.

```mermaid
flowchart TD
    subgraph Sources["Fontes públicas"]
        P["Planalto"]
        C["Câmara dos Deputados"]
        I["IBGE"]
    end

    P --> ING["scripts/ingest.ts"]
    C --> ING
    I --> ING

    ING --> N["Normalização e corpus JSONL"]
    N --> ART["Artefato do GitHub Actions"]

    ART -. "carga manual autorizada" .-> LOAD["scripts/load.ts"]
    LOAD --> MIG["Runner de migrations"]
    LOAD --> DB[("PostgreSQL + pgvector")]

    GOLD["eval/golden.jsonl"] --> EVAL["scripts/eval-retrieval.ts"]
    DB --> EVAL
    EVAL --> METRICS["Recall@K · MRR · tier leaks"]

    classDef source fill:#202B23,stroke:#829B7A,color:#F3F1E8
    classDef process fill:#1A242D,stroke:#6B91A8,color:#F3F1E8
    classDef store fill:#24291F,stroke:#A7B78E,color:#F3F1E8
    class P,C,I source
    class ING,N,ART,LOAD,MIG,EVAL,METRICS process
    class DB,GOLD store
```

### Visão de evolução — não representa funcionalidades concluídas

A evolução planejada inclui busca híbrida lexical + densa, reranking, respostas geradas com citações verificáveis e uma interface de consulta. Esses componentes não devem ser interpretados como recursos já entregues.

## Roadmap

| Etapa | Estado | Escopo |
| --- | --- | --- |
| Fundação | **Concluída** | Next.js, TypeScript, lógica de domínio, testes e CI |
| Dados e ingestão | **Parcial** | Conectores, normalização, loader e embeddings; carga operacional no Neon ainda depende dos gates |
| Recuperação e avaliação | **Parcial** | Baseline lexical e golden set; busca híbrida ainda pendente |
| Respostas confiáveis | **Planejada** | Geração com citações obrigatórias, validação de referências e testes adversariais |
| Produto | **Planejada** | Interface de chat, limites de uso, telemetria e demonstração publicada |

## Tecnologias

| Área | Ferramentas |
| --- | --- |
| Aplicação | Next.js 16, React 19, TypeScript |
| Dados | PostgreSQL, pgvector |
| Persistência e consultas | Kysely, `pg` |
| Autenticação | Better Auth — configuração server-side |
| Avaliação e testes | Vitest, golden set, recall@K e MRR |
| Qualidade e automação | ESLint, GitHub Actions |
| Embeddings | Gemini API |

## Como executar localmente

### Pré-requisitos

- Node.js **26**, conforme [.nvmrc](.nvmrc).
- npm.
- PostgreSQL compatível com o schema do projeto para os fluxos que acessam o banco.

### Instalação

Clone o repositório e instale as dependências:

```bash
git clone https://github.com/Alex5762/cidadao-rag.git
cd cidadao-rag
npm ci
```

Crie seu arquivo local de ambiente a partir do exemplo:

```bash
cp .env.example .env.local
```

Preencha as variáveis necessárias para o fluxo que pretende executar. Nunca versione `.env.local`, segredos, chaves de API ou URLs de conexão reais.

### Aplicação

```bash
npm run dev
```

A aplicação Next.js fica disponível em [http://localhost:3000](http://localhost:3000).

### Verificações locais

```bash
npm test
npm run lint
npm run typecheck
npm run build
```

### Ingestão e avaliação

A ingestão pode ser executada separadamente:

```bash
npm run ingest -- --itens=100
```

A avaliação lexical exige um banco com o corpus preparado e uma conexão configurada em `DATABASE_URL`:

```bash
npm run eval -- --min-recall=0.5 --top-k=8
```

A avaliação consulta o banco configurado. Confira cuidadosamente o destino antes de executá-la.

## Segurança operacional

> [!WARNING]
> **Não execute `npm run migrate` ou `npm run load` contra o Neon sem concluir a confirmação do projeto, branch e banco de destino, revisar backup e rollback e obter autorização operacional explícita.**

- `npm run migrate` executa DDL no banco configurado.
- `npm run load` executa o runner de migrations e grava documentos e embeddings.
- No workflow agendado, a coleta publica o artefato do corpus; a carga no Neon não é executada.
- No acionamento manual do workflow, `enable_neon_load` permanece desativado por padrão e precisa ser habilitado explicitamente para aquela execução.
- A configuração do Better Auth existe no servidor, mas cadastro e login por e-mail/senha permanecem desativados até que a verificação de e-mail esteja implementada.
- O endpoint de consulta integrado à sessão e a experiência completa de chat ainda não fazem parte do produto disponível.

Consulte os gates e o estado operacional antes de qualquer operação de escrita no banco.

## Documentação

| Documento | Conteúdo |
| --- | --- |
| [Estado do projeto](docs/ESTADO.md) | Estado observado, limitações e gates operacionais |
| [Jornada técnica](docs/JORNADA.md) | Histórico de diagnósticos e decisões de evolução |
| [ADR-0001](docs/ADR/0001-fontes-e-ingestao-no-runner.md) | Fontes de dados e estratégia de ingestão |
| [ADR-0002](docs/ADR/0002-autenticacao-e-rbac.md) | Autenticação, origem confiável do papel e RBAC |
| [Migrations](docs/database-migrations.md) | Runner, checksums, transações e reconciliação |
| [Golden set](eval/golden.jsonl) | Casos de referência para avaliação da recuperação |

## Licença

Este projeto está licenciado sob a [MIT](LICENSE).

---

<div align="center">

Desenvolvido por **Joseph Alexsander**

</div>
