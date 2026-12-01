# Orbe ERP: regras do projeto

@apps/web/AGENTS.md

Protótipo de ERP AI-first para PMEs brasileiras. Plano completo em `docs/plano.md`.

Monorepo pnpm (plano, seção 3): a demo mora em `apps/web`; `packages/*` recebe o que for saindo
dela na Fase 0. Os caminhos `lib/…` abaixo são relativos a `apps/web`.

## Constituição (não negociável)
- **Toda escrita passa por `executeAction()`** (`lib/actions/index.ts`): valida o Zod, roda numa transação, grava `activity` com `undo`. Nada de SQL de escrita fora de `lib/core`.
- **A IA nunca executa escrita direto.** Ações com risco ≠ `leitura` viram proposta (cartão) e só rodam após o clique do usuário (`lib/agents/copilot.ts → handleToolCall`).
- **Dinheiro é inteiro em centavos** (`lib/core/money.ts`). Alíquotas em pontos-base.
- **Razão imutável** (`lib/core/ledger.ts`): `postEntry` recusa desbalanceado; correção só com `reverseEntry`. Gatilhos SQL impedem UPDATE/DELETE em `journal_lines`.
- **Ambiguidade vai para o humano**: `resolveParty`/`resolveProduct` dão erro quando há mais de uma opção; a conciliação manda para a Inbox.
- Toda ação nova no catálogo precisa de `preview` legível (é o que o usuário confirma) e, se possível, `undo`.

## Como trabalhar
- Na raiz: `pnpm test` (vitest, banco em memória) · `pnpm typecheck` · `pnpm lint` · `pnpm dev` (rodam em todos os pacotes do workspace)
- Postgres 16 local: `pnpm db:up` / `pnpm db:down` (`docker-compose.yml`, ver `docs/banco-local.md`). A demo ainda não usa.
- O banco da demo fica em `~/.orbe-erp/demo.db` (fora do projeto, para o watcher do Next não entrar em loop). Use `POST /api/reset` para semear de novo.
- Next.js 16 com Cache Components: páginas leem o banco após `await connection()` e têm `loading.tsx` próprio.
- `node:sqlite` devolve objetos sem protótipo: espalhe (`{...row}`) antes de passar para componentes cliente (ver `plain()` em `repo.ts`).
- Textos de interface e mensagens de erro em português do Brasil.
