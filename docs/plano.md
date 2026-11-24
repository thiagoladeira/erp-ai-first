# Plano — ERP AI-First para PMEs brasileiras

## Contexto
O objetivo é um ERP **AI-first**: o usuário opera o negócio conversando com agentes ("lança essa nota", "quanto tenho a receber esta semana?") e o sistema age, valida e se recusa quando os números não fecham. O alvo são **PMEs no Brasil**, em **SaaS multi-tenant**, com código próprio. O ERPClaw (avansaber/erpclaw) serve de inspiração de arquitetura, não de base de código. Canais como WhatsApp, Telegram e Microsoft Teams entram depois, por meio de uma camada de adaptadores prevista desde o início.

Premissas que adotei porque você não respondeu a segunda rodada de perguntas (todas podem mudar): stack **TypeScript + Postgres**; MVP **Financeiro + Vendas + NF**; time pequeno, com o desenvolvimento feito em boa parte por agentes (Claude Code).

---

## 1. Avaliação do ERPClaw

**O que ele acerta e vale copiar:**
- **As regras ficam no código, não no prompt.** A IA não "faz contabilidade": ela chama ações que validam partidas dobradas, valores em Decimal, conciliação de três vias (pedido, recebimento e nota) e bloqueios de período. É a ideia mais importante do projeto.
- **Razão imutável.** Um lançamento postado nunca é editado. Cancelar gera um estorno, e toda mudança tem trilha de auditoria.
- **Catálogo de ações como superfície única.** São 496 ações e o MCP expõe só 3 meta-tools (`list_actions`, `describe_action`, `action`). Isso evita encher o contexto do modelo com centenas de tools.
- **Confirmação proporcional ao risco.** Ações rotineiras executam quando o usuário pediu. Só as destrutivas (fechar exercício, restaurar backup, gerar arquivo bancário) pedem um segundo "sim".
- **Fonte da verdade explícita.** O agente é proibido de responder de memória: precisa consultar o ERP no mesmo turno e nunca "chuta" a empresa (erro de entidade errada).
- **Testes por comportamento.** Centenas de testes de regressão por domínio.

**Por que não usar como base:**
- **Só EUA:** US GAAP, folha americana, W-2/1099 e NACHA. Não tem NF-e/NFS-e, Pix, boleto, SPED, Simples Nacional nem CBS/IBS. O núcleo fiscal precisaria ser refeito.
- **Local-first e monousuário:** SQLite, cada ação é um script `python3 db_query.py` chamado como subprocesso. Não serve para SaaS multi-tenant.
- **Risco de projeto:** cerca de 100 dos 103 commits são de um único autor, o histórico vem em releases agregadas e o projeto existe desde fev/2026. Há um único mantenedor.
- **GPL v3:** um fork amarra a licença do produto.

**Conclusão:** é uma ótima referência de *princípios* e de *contrato agente↔ERP*. A implementação para o Brasil será nossa.

---

## 2. Tese do produto (o que torna o produto diferente)
1. **A conversa é a interface principal e a tela serve para revisar.** A UI tradicional existe para conferir, aprovar e fazer ajustes finos.
2. **Inbox de exceções em vez de telas de cadastro.** Os agentes processam o fluxo normal (XML de compra, extrato, boleto) e só levam ao humano o que é ambíguo.
3. **Autonomia graduada por tenant e por ação:** `sugerir` → `executar com confirmação` → `executar e avisar` → `autônomo`. Cada ação pode subir de nível conforme a confiança acumulada.
4. **"Explique este número."** Todo valor de relatório leva até os lançamentos e documentos de origem, com uma explicação em linguagem natural.
5. **Agentes proativos:** cobrança de inadimplentes, previsão de caixa, alerta de margem negativa, preparação do fechamento mensal para o contador.

---

## 3. Arquitetura

```
Canais ──> Gateway de Canais (adaptadores: Web chat | WhatsApp | Telegram | Teams)
              │  identidade do usuário + tenant + permissões
              ▼
        Orquestrador de Agentes (Claude: roteamento de modelo, memória da conversa,
              │                  política de autonomia, confirmação)
              ▼
        Catálogo de Ações (tipado, Zod) ── também exposto como MCP server e REST
              │  validação, RBAC, idempotência, auditoria
              ▼
        Núcleo de Domínio determinístico (sem LLM)
          Razão/GL · Financeiro · Vendas · Fiscal · Cadastros · (Compras/Estoque)
              ▼
        Postgres (RLS por tenant) + Event log/auditoria + Object storage (XML/PDF)
              ▲
        Integrações BR: emissor NF-e/NFS-e · bancos/Open Finance · Pix/boleto
```

**Regras de engenharia (contrato do sistema):**
- Dinheiro em centavos (`bigint`) ou `numeric`, nunca `float`. Arredondamento centralizado.
- A IA **nunca** gera SQL de escrita. Toda escrita passa por uma ação do catálogo. Consultas analíticas passam por uma **camada semântica** (métricas e dimensões declaradas) que compila para SQL somente leitura, com RLS ativo.
- Lançamentos imutáveis com estorno, período fechado bloqueado e sequência numerada sem lacunas.
- Toda ação é idempotente (`idempotency_key`) e auditada com usuário, agente, canal, modelo e conversa de origem.
- Multi-tenancy com `tenant_id` em todas as tabelas e políticas RLS, testadas automaticamente (um teste por tabela garante o isolamento).
- O mesmo catálogo de ações alimenta UI, API pública, MCP e agentes, sem lógica duplicada.

**Stack (premissa):** Node 22 + TypeScript, monorepo pnpm/Turborepo; API em Hono ou Fastify; Drizzle ORM; Postgres 16; pg-boss para filas e jobs; Next.js no front; `@modelcontextprotocol/sdk`; Claude API com roteamento por modelo (Haiku 5.5 para classificação e extração simples, Sonnet 5.5 como padrão, Opus 5.5 para fechamento e análises complexas) e prompt caching do catálogo.

**Estrutura de repositório proposta (`/home/ubuntu/Projects/erp-ai-first`):**
```
apps/web            Next.js (chat + telas de revisão)
apps/api            HTTP + webhooks
apps/worker         jobs (conciliação, cobrança, sync bancário)
apps/mcp            MCP server sobre o catálogo
packages/core       domínio determinístico (gl, financeiro, vendas, fiscal)
packages/actions    catálogo tipado (schema, risco, permissão, handler)
packages/agents     orquestrador, prompts, políticas de autonomia
packages/channels   adaptadores de canal (web primeiro)
packages/integrations  nfe, bancos, pix-boleto (interfaces + provedores)
packages/db         schema Drizzle, migrations, políticas RLS
evals/              cenários conversacionais "golden" + métricas
docs/               visão, ADRs, glossário fiscal
```

---

## 3.1 Interface (como o usuário acessa)

**Princípio:** a conversa e as telas funcionam juntas. O Copiloto entende a tela aberta, e toda resposta dele pode virar uma tela para conferir. Tudo o que o agente faz também pode ser feito à mão, e as duas vias passam pelo mesmo catálogo de ações.

**Pontos de acesso, em ordem de entrega:**
1. **Web app** (Next.js, desktop, responsivo). É a interface principal no MVP.
2. **PWA mobile:** Hoje, Inbox, aprovações, chat por voz e câmera para fotografar boletos e notas.
3. **Canais (Fase 3):** WhatsApp, Telegram e Teams com escopo reduzido (perguntas, aprovações por botão, envio de documentos). Nada de cadastro complexo por chat.
4. **MCP/API:** para usuários avançados ligarem o ERP ao Claude Desktop ou a outros agentes.

**Layout do web app:**
```
┌──────────┬───────────────────────────────────────────┬──────────────────────┐
│ ⌘K Pergunte ou busque...                                                     │
├──────────┼───────────────────────────────────────────┼──────────────────────┤
│ Hoje     │  HOJE — sex, 17 out                       │ COPILOTO             │
│ Inbox (7)│  Caixa: R$ 48.210  │ Receber hoje: 12.300 │ > emite a nota do    │
│ Vendas   │  Pagar hoje: 8.950 │ Vencidos: 3 (4.100)  │   pedido 1042        │
│ Financ.  │                                           │ ┌──────────────────┐ │
│ Fiscal   │  Precisa de você                          │ │ NFS-e • Acme Ltda│ │
│ Cadastros│  • 2 lançamentos do extrato sem par       │ │ Consultoria  5.000│ │
│ Relatór. │  • NF de compra com CFOP divergente       │ │ ISS 2% ...  -100 │ │
│ ──────── │  • Cliente X 15 dias em atraso → cobrar?  │ │ Risco: fiscal ⚠  │ │
│ Atividade│                                           │ │[Emitir][Editar]  │ │
│ dos      │  O que os agentes fizeram hoje            │ └──────────────────┘ │
│ agentes  │  ✓ 41 transações conciliadas  [desfazer]  │ 📎 arraste XML/PDF   │
│ Config   │  ✓ 6 lembretes de cobrança enviados       │ 🎤                   │
└──────────┴───────────────────────────────────────────┴──────────────────────┘
```
- **Barra ⌘K:** linguagem natural e navegação no mesmo campo ("contas a pagar da semana", "novo pedido para Acme").
- **Hoje:** o dia em uma tela (caixa, vencimentos e exceções), em vez de um dashboard genérico.
- **Inbox de exceções:** cartões com a proposta do agente, a evidência (XML, linha do extrato, histórico) e os botões Aprovar / Editar / Rejeitar. Itens de baixo risco podem ser aprovados em lote.
- **Cartões de confirmação** no chat: o documento real (nota, título, lançamento) é mostrado com um selo de risco antes de executar. O chat nunca pede "confirma? s/n" em texto puro.
- **UI gerativa:** a resposta do agente pode trazer tabela, gráfico ou documento, com um link "abrir na tela" para a lista filtrada correspondente.
- **"Explique este número":** clicar em qualquer valor abre o detalhamento até os lançamentos, com uma explicação em português.
- **Linha do tempo dos agentes:** tudo o que foi feito automaticamente, com quem fez, por quê e o botão desfazer/estornar.
- **Entrada de documentos:** arrastar e soltar, upload, câmera ou um e-mail de entrada por tenant (ex.: `notas@empresa.erp...`).
- **Telas clássicas** (listas com filtros, formulários de documento) continuam existindo para conferência e ajuste fino.
- **Acesso do contador:** um papel próprio, com somente leitura e exportações.

**Técnico:** Next.js + shadcn/ui, streaming por SSE do orquestrador, componentes de "tool result" registrados por tipo de ação (cada ação do catálogo declara como seu resultado e sua prévia são renderizados).

## 4. Brasil: fiscal e financeiro
- **Emissão de NF-e, NFC-e e NFS-e por provedor** (ex.: Focus NFe, PlugNotas, NFE.io), atrás de uma interface `FiscalEmitter`. Um emissor próprio só depois. NFS-e no padrão nacional.
- **Motor tributário orientado a dados:** regimes (Simples Nacional, Lucro Presumido, Lucro Real), CFOP, NCM, CST/CSOSN e as regras de **transição da Reforma Tributária (CBS/IBS, Imposto Seletivo)** guardadas como tabelas versionadas por vigência, não como `if` no código. Validar com contador/tributarista antes de cada release fiscal.
- **Recebíveis:** Pix (QR dinâmico e conciliação por webhook) e boleto, via provedor (ex.: Asaas, Efí, Banco Inter) atrás de `PaymentProvider`.
- **Bancos:** importação de OFX/CNAB no MVP e Open Finance depois. Conciliação automática com IA para os casos ambíguos.
- **Contabilidade:** no MVP, plano de contas gerencial e exportação para o contador (lançamentos e XMLs). SPED (ECD/EFD) fica para uma fase posterior.

---

## 5. Roadmap

**Fase 0 — Fundação (4–6 semanas)**
- Monorepo, CI, Postgres com RLS e testes de isolamento, autenticação (com tenant/usuário/papel), auditoria.
- `packages/actions`: definição de ação (`schema`, `risk`, `permission`, `handler`) e o executor único.
- GL de partidas dobradas, imutável, com estorno e bloqueio de período (tudo testado).
- Orquestrador mínimo com web chat + 3 meta-tools (no padrão do ERPClaw) e confirmação por risco.
- Primeira bateria de evals: o agente consulta antes de afirmar, recusa empresa ambígua e não inventa valores.

**Fase 1 — MVP (≈ 4–5 meses)**
- Cadastros (clientes, fornecedores, produtos/serviços, com consulta de CNPJ).
- Vendas: orçamento → pedido → faturamento → NF-e/NFS-e.
- Financeiro: contas a pagar/receber, Pix/boleto, régua de cobrança, importação de extrato, conciliação assistida, fluxo de caixa e DRE gerencial.
- Captura de documentos: XML de NF de compra, foto ou PDF de boleto → lançamento a pagar sugerido.
- Inbox de exceções + "explique este número".
- 3 a 5 clientes piloto reais.

**Fase 2 — Operação**
- Compras e estoque (custo médio, entrada pelo XML, inventário), comissões, centros de custo.
- Agentes proativos (previsão de caixa, inadimplência, margem) e autonomia graduada configurável.

**Fase 3 — Canais e contabilidade**
- Adaptadores para WhatsApp (API oficial do Cloud), Telegram e Microsoft Teams, com vínculo de identidade e permissões por canal (ex.: no WhatsApp só leitura e aprovações).
- Integração com escritórios contábeis e SPED.

**Fase 4 — Plataforma**
- API pública e MCP para terceiros, extensões verticais (clínicas, food service, distribuição etc.).

---

## 6. Riscos principais
| Risco | Mitigação |
|---|---|
| A IA executa uma ação errada com efeito fiscal ou financeiro | Regras determinísticas, confirmação por risco, estorno sempre possível, evals em CI |
| Complexidade e mudanças fiscais (Reforma Tributária) | Emissão via provedor, tabelas por vigência, revisão por tributarista |
| Vazamento entre tenants | RLS obrigatório, teste de isolamento por tabela, consultas da IA só pela camada semântica |
| Custo de LLM por cliente | Roteamento por modelo, prompt caching, catálogo carregado sob demanda (meta-tools) |
| Escopo de ERP explode | MVP restrito a Financeiro + Vendas + NF, validado com pilotos |

---

## 6.1 Entrega imediata: demo funcional em 1 dia

**Objetivo:** um protótipo navegável com o layout da seção 3.1 e o Copiloto agindo de verdade sobre dados de exemplo, para mostrar a investidores, sócios e clientes piloto. O código já segue a arquitetura-alvo (catálogo de ações tipado + núcleo determinístico), então evolui para o MVP em vez de ser jogado fora.

**Stack da demo:** um app Next.js (App Router) + TypeScript + Tailwind/shadcn/ui; SQLite (better-sqlite3 + Drizzle) com dados semeados de uma empresa fictícia ("Padaria Bom Grão Ltda" ou "Acme Consultoria"); Anthropic SDK com tool use sobre o catálogo e streaming. Ambiente verificado: Node 24, pnpm 12 e Docker disponíveis.

**Modos do Copiloto:**
- Com `ANTHROPIC_API_KEY` em `.env.local`: Claude real (Sonnet 5.5), com as ações como tools.
- Sem chave: **modo roteirizado**, que reconhece por padrão de texto ~10 pedidos de demonstração e chama as mesmas ações. A apresentação funciona offline.

**Escopo da demo (o que funciona de verdade sobre o banco local):**
1. Layout em três colunas (menu, área de trabalho e Copiloto) + barra ⌘K.
2. **Hoje:** caixa, receber/pagar hoje, vencidos, "precisa de você" e atividade dos agentes, tudo calculado do banco.
3. **Inbox de exceções:** cartões com evidência e botões Aprovar/Editar/Rejeitar que alteram os dados.
4. **Vendas:** lista de pedidos e o fluxo pedido → faturar.
5. **Financeiro:** contas a receber e a pagar, baixa de título, importação de um extrato OFX de exemplo com conciliação sugerida.
6. **Fiscal:** emissão de NF-e/NFS-e **simulada** (prévia com impostos, número e protocolo fictícios marcados "SIMULAÇÃO").
7. **Copiloto:** perguntas ("quanto tenho a receber esta semana?") e ações ("emite a nota do pedido 1042", "lança esse boleto") com **cartão de confirmação** e selo de risco.
8. **"Explique este número"** nos cards do Hoje, com detalhamento até os títulos e lançamentos.
9. **Linha do tempo dos agentes** com desfazer (estorno).
10. Upload de XML de NF de compra de exemplo → conta a pagar sugerida.

**Fora da demo (deixar claro na apresentação):** login real e multi-tenant/RLS, emissão fiscal real, bancos e Pix reais, mobile e canais.

**Estrutura (`/home/ubuntu/Projects/erp-ai-first`):**
```
app/(shell)/{hoje,inbox,vendas,financeiro,fiscal,atividade}/page.tsx
app/api/copilot/route.ts      streaming + tool use (ou modo roteirizado)
lib/db/{schema.ts,seed.ts}    SQLite + dados de exemplo
lib/core/                     regras: títulos, baixa, estorno, cálculo simples de impostos
lib/actions/                  catálogo: {name, schema zod, risk, handler, preview}
components/copilot/           chat, cartões de confirmação, resultados por ação
components/cmdk/              barra ⌘K
samples/                      extrato.ofx, nfe-compra.xml
```

**Ordem de execução (uma sessão de trabalho):**
1. Scaffold + schema + seed (≈1h).
2. Núcleo + catálogo de ações com testes rápidos (≈1–2h).
3. Shell/layout e as telas Hoje, Inbox, Vendas, Financeiro e Fiscal (≈2–3h).
4. Copiloto: rota de streaming, tools, cartões de confirmação, modo roteirizado (≈2h).
5. ⌘K, explique-este-número, linha do tempo, upload de XML, polimento (≈1–2h).
6. Roteiro de demonstração (`docs/roteiro-demo.md`) com a sequência de cliques e frases.

**Verificação da demo:** `pnpm dev` sobe em `localhost:3000`; os testes do núcleo (`pnpm test`) passam; o roteiro completo é percorrido no navegador (via `run`/screenshots) nos dois modos do Copiloto; `pnpm build` passa sem erros.

## 7. O que faço ao aprovar este plano (primeira entrega)
0. **Primeiro, a demo da seção 6.1.** Os itens abaixo vêm em seguida.
1. `docs/visao.md` (tese, público, diferenciais), `docs/adr/0001…` (stack, multi-tenancy RLS, catálogo de ações, imutabilidade do GL, política de autonomia/confirmação, IA sem SQL de escrita) e `docs/roadmap.md`.
2. `CLAUDE.md` do repo com a "constituição" do sistema (as regras da seção 3) para guiar o desenvolvimento com agentes.
3. Esqueleto do monorepo da Fase 0 (estrutura acima, CI, Postgres via docker-compose, primeira migration com `tenant` e `audit_log` + RLS).

## Verificação
- `pnpm test` passa, incluindo testes de RLS (um tenant não lê nem escreve dados de outro) e do GL (lançamento desbalanceado é rejeitado; estorno zera o saldo).
- `docker compose up` sobe o Postgres e a API responde `/health`.
- O MCP server lista as 3 meta-tools no MCP Inspector.
- A suíte de evals roda pelo menos um cenário conversacional ponta a ponta.
