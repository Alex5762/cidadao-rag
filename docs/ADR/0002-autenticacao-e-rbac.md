# ADR-0002 — Autenticação e origem confiável do papel de acesso

Data: 2026-11-30 · Status: Proposta aceita para implementação

## Contexto

O projeto já possui a regra de visibilidade dos trechos (visitante, assinante, admin) e as consultas lexical/vetorial derivam a allowlist a partir de um papel validado. Ainda não existem provedor de identidade, sessão de usuário, login, cadastro ou endpoint de consulta.

Validar que uma string representa um dos três papéis não autentica quem a enviou. Portanto, o papel nunca pode vir diretamente de body, query string, parâmetro de rota ou header controlado pelo cliente.

## Opções consideradas

| Opção | Pontos fortes | Custos/limitações para este projeto |
| --- | --- | --- |
| **Better Auth** | Open source; integração documentada com Next.js 16; PostgreSQL nativo; sessões e usuários persistidos; campos adicionais tipados e protegidos contra escrita pelo cliente. | Exige manter o schema de autenticação e configurar o envio de e-mails caso a verificação de endereço seja obrigatória. |
| **Auth.js** | Open source; integrações com provedores OAuth, magic links e adapters de banco; suporta sessões em banco. | O fluxo Credentials não persiste usuários por padrão e deixa hash de senha, recuperação e rate limit para a aplicação. Adiciona mais lógica própria caso o primeiro fluxo seja e-mail/senha. |
| **Clerk** | Integração pronta para Next.js e RBAC/metadata; reduz trabalho operacional de autenticação. | Serviço externo e dependência de fornecedor; papéis customizados de Organization em produção exigem add-on B2B. O projeto já usa Neon e pretende manter a autoridade dos dados no PostgreSQL. |

## Decisão

Adotar **Better Auth** com seu adaptador PostgreSQL, integrado ao App Router do Next.js 16.

Motivos:
1. Evita implementar manualmente sessão, cookies, login e persistência de identidade.
2. Usa o PostgreSQL já existente, sem introduzir outro serviço obrigatório.
3. Permite declarar campos adicionais do usuário como server-owned com input: false.
4. A integração documentada usa um Route Handler em /api/auth/[...all] e permite ler a sessão em Server Components, Route Handlers e Server Actions.

### Modelo dos papéis

O atributo de aplicação será accessTier, separado de quaisquer papéis administrativos internos do Better Auth:

- **visitante**: acesso anônimo, sem conta; também será o nível inicial de uma conta recém-criada.
- **assinante**: concedido somente por uma fonte confiável de entitlement (futuro webhook de pagamento verificado ou ação administrativa autorizada). Cadastro e login não concedem esse nível.
- **admin**: concedido apenas por procedimento administrativo confiável, nunca pelo cadastro público nem por input do navegador.

O campo accessTier será um campo adicional do usuário com enumeração explícita, input: false e leitura disponível no servidor. Não será usado o plugin Admin apenas para representar os tiers do produto: a função de administração de usuários do provedor e o nível de acesso ao conteúdo são conceitos distintos.

A lógica existente em permissions.ts continua sendo a fonte única para validar papéis e derivar os tiers visíveis. O papel passado a lexicalSearchSql e vectorSearchSql será extraído de uma sessão validada no servidor ou será visitante quando não houver sessão.

### Sessão e fronteira de autorização

- Sessões serão persistidas no PostgreSQL e verificadas no servidor com auth.api.getSession({ headers: await headers() }).
- O cookie de sessão do provedor será tratado como segredo de autenticação; não aceitaremos um objeto de sessão ou papel reconstruído pelo cliente.
- A autorização será repetida em cada Route Handler/Server Action que leia dados protegidos. O proxy.ts poderá melhorar redirecionamentos, mas não substituirá as verificações no servidor.
- A consulta ao RAG aplicará o filtro de tier no SQL antes de qualquer trecho chegar ao futuro modelo de geração.
- A resposta pública não poderá alterar accessTier; atualizações virão apenas de serviços internos verificados ou ações administrativas autorizadas.

## Banco e migrações

- Manter as tabelas de autenticação em um schema PostgreSQL dedicado (auth) para separar identidade das tabelas do corpus (documentos, trechos, etc.).
- Gerar o SQL de schema compatível com a versão fixada do Better Auth e revisar/commitar a migration como arquivo sequencial em db/migrations/.
- Não executar o comando de migração do Better Auth diretamente contra Neon. A aplicação no Neon continuará reservada à etapa operacional final, usando o runner versionado já existente, backup e revisão do destino.
- A configuração da aplicação usará conexão PostgreSQL com TLS validado e variáveis de ambiente; nenhum segredo será versionado.

## Etapas de implementação

1. Fixar a versão do Better Auth e adicionar a configuração server-side, sem executar migrations.
2. Gerar e revisar as migrations no repositório, com testes de schema e do campo accessTier.
3. Adicionar Route Handler, leitura de sessão no servidor e helpers de autorização.
4. Adicionar UI de cadastro/login apenas depois de decidir o mecanismo de verificação de e-mail e configurar entrega de mensagens.
5. Integrar a sessão ao endpoint de consulta e testar tentativa de escalada de visitante para assinante/admin.
6. Aplicar migrations e validar dados somente na etapa operacional controlada do Neon.

## Fora de escopo desta decisão

- Escolha do provedor de e-mail e domínio remetente.
- Integração com gateway de pagamento/assinatura.
- OAuth social (Google/GitHub).
- Multi-tenancy ou organizações.
- Aplicação das migrations no Neon.

## Referências

- Better Auth — integração Next.js: https://better-auth.com/docs/integrations/next
- Better Auth — PostgreSQL: https://better-auth.com/docs/adapters/postgresql
- Better Auth — campos adicionais do usuário e input: false: https://better-auth.com/docs/concepts/database
- Better Auth — cookies e sessões: https://better-auth.com/docs/concepts/cookies
- Auth.js — adapters e estratégias de sessão: https://authjs.dev/reference/core/adapters
- Auth.js — Credentials: https://authjs.dev/getting-started/authentication/credentials
- Clerk — roles e permissões: https://clerk.com/docs/guides/organizations/control-access/roles-and-permissions

## Consequências

- O projeto terá uma fronteira clara entre identidade (Better Auth), entitlement (accessTier) e regras de consulta (permissions.ts).
- Contas novas não ganham acesso de assinante automaticamente.
- O primeiro usuário administrador será provisionado por procedimento operacional seguro, fora do cadastro público.
- Nenhuma tabela ou dado será criado no Neon durante as próximas etapas de implementação em GitHub.
