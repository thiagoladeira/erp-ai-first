# Orbe: ERP AI-first (protótipo de demonstração)

Protótipo navegável de um ERP para PMEs brasileiras. O usuário opera o negócio **conversando com o
Copiloto** e o sistema age, valida e se recusa quando os números não fecham. Todos os dados são de uma
empresa fictícia (Nexo Tecnologia, Simples Nacional, São Paulo).

> **Demonstração.** Emissão de NF-e/NFS-e, Pix, WhatsApp e banco são **simulados**. Não há login nem
> multi-tenant. O plano do produto real está em [`docs/plano.md`](docs/plano.md).

## Rodar

```bash
pnpm install
cp .env.example apps/web/.env.local   # opcional: coloque ANTHROPIC_API_KEY para usar o Claude
pnpm dev                              # http://localhost:3000
```

O repositório é um monorepo pnpm (estrutura do `docs/plano.md`, seção 3): a demo fica em `apps/web` e
os comandos da raiz valem para todos os pacotes. O Postgres 16 da Fase 0 sobe com `pnpm db:up`
(precisa de Docker; veja [`docs/banco-local.md`](docs/banco-local.md)). A demo ainda usa SQLite e não
depende dele.

- **Sem chave de API:** o Copiloto roda no *modo roteirizado*, que entende as frases do roteiro
  (`docs/roteiro-demo.md`) e chama as mesmas ações do catálogo.
- **Com `ANTHROPIC_API_KEY`:** o Copiloto usa `claude-opus-5-5` com as ações como ferramentas.
- **Reiniciar a demo:** botão "Reiniciar demonstração" no rodapé do menu, que volta os dados ao estado inicial.
- Testes: `pnpm test` · Tipos: `pnpm typecheck` · Lint: `pnpm lint`

## O que tem na demo

| Tela | O que mostra |
|---|---|
| **Hoje** | Caixa, a receber/pagar hoje, vencidos ("explique este número" em cada card), saldo projetado, pendências e o que os agentes fizeram |
| **Inbox** | Exceções dos agentes com evidência e botões Aprovar / alternativas / Descartar |
| **Vendas** | Orçamentos (enviar, aprovar → vira pedido com os mesmos preços, recusar) e pedidos; faturar gera NF-e (produtos) e/ou NFS-e (serviços) |
| **Financeiro** | Contas a receber/pagar, cobrança, baixa/estorno, importação de extrato OFX com conciliação automática, NF-e de compra via XML |
| **Fiscal** | Notas emitidas (simuladas) com destaque de CBS/IBS de teste 2026 |
| **Cadastros** | Clientes, fornecedores e catálogo com criar/editar; CPF/CNPJ validado, NCM para produto, código LC 116 e ISS para serviço |
| **Relatórios** | DRE gerencial, balancete (débitos = créditos) e projeção de caixa |
| **Atividade** | Trilha de auditoria com **Desfazer** (gera estorno, nada é apagado) |
| **Copiloto** | Chat lateral com cartões de confirmação, anexos (.ofx / .xml) por arrastar e soltar; Ctrl+K pergunta ou navega |

## Arquitetura (o que já é a base do produto)

Caminhos relativos a `apps/web`.

```
UI (telas + Copiloto + Ctrl K)
        │  tudo passa pelo mesmo caminho
        ▼
lib/actions   catálogo tipado (Zod): nome, risco, prévia, execução, desfazer
        │  executeAction(): valida → transação → auditoria → resolve inbox
        ▼
lib/core      regras determinísticas, sem LLM: razão de partidas dobradas imutável,
              cadastros (CPF/CNPJ), orçamentos, vendas/faturamento, financeiro, conciliação,
              NF-e (XML), impostos, relatórios
        ▼
lib/db        SQLite (node:sqlite) com valores em centavos e gatilhos de imutabilidade
lib/agents    Copiloto: Claude com as ações como ferramentas, ou modo roteirizado
```

Princípios (veja `CLAUDE.md`):
- A IA **nunca** escreve no banco. Leituras executam direto; escritas viram **cartão de confirmação**.
- Dinheiro em centavos inteiros. O razão é imutável e se corrige só por estorno.
- Ambiguidade (dois clientes, dois títulos com o mesmo valor) vai para o humano, nunca para um chute.
