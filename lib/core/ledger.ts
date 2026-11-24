import type { DB } from "../db";
import { nowIso } from "./dates";
import { assertCents, type Cents } from "./money";

/** Plano de contas gerencial (simplificado para a demo). */
export const ACCOUNTS = {
  banco: { code: "1.1.01", name: "Banco conta corrente", nature: "D" },
  clientes: { code: "1.1.02", name: "Clientes a receber", nature: "D" },
  fornecedores: { code: "2.1.01", name: "Fornecedores a pagar", nature: "C" },
  impostos_recolher: { code: "2.1.02", name: "Impostos a recolher (DAS)", nature: "C" },
  capital: { code: "2.3.01", name: "Patrimônio líquido", nature: "C" },
  receita_produtos: { code: "3.1.01", name: "Receita de venda de produtos", nature: "C" },
  receita_servicos: { code: "3.1.02", name: "Receita de serviços", nature: "C" },
  deducoes: { code: "3.2.01", name: "Impostos sobre vendas (Simples)", nature: "D" },
  despesas: { code: "4.1.01", name: "Despesas operacionais", nature: "D" },
  custo_mercadorias: { code: "4.2.01", name: "Compras de mercadorias", nature: "D" },
  tarifas: { code: "4.3.01", name: "Tarifas bancárias", nature: "D" },
} as const;

export type Account = keyof typeof ACCOUNTS;

export interface Line {
  account: Account;
  debit?: Cents;
  credit?: Cents;
}

export interface EntryInput {
  date: string;
  memo: string;
  refType?: string;
  refId?: number;
  lines: Line[];
}

export class LedgerError extends Error {}

/** Posta um lançamento de partidas dobradas. Recusa qualquer lançamento desbalanceado. */
export function postEntry(db: DB, e: EntryInput): number {
  if (e.lines.length < 2) throw new LedgerError("Lançamento precisa de pelo menos duas linhas");
  let d = 0;
  let c = 0;
  for (const l of e.lines) {
    const debit = l.debit ?? 0;
    const credit = l.credit ?? 0;
    assertCents(debit, "débito");
    assertCents(credit, "crédito");
    if (debit < 0 || credit < 0) throw new LedgerError("Valores negativos não são permitidos");
    if ((debit > 0) === (credit > 0)) throw new LedgerError("Cada linha é débito OU crédito");
    if (!(l.account in ACCOUNTS)) throw new LedgerError(`Conta inexistente: ${l.account}`);
    d += debit;
    c += credit;
  }
  if (d !== c) throw new LedgerError(`Lançamento desbalanceado: débitos ${d} ≠ créditos ${c}`);

  const r = db
    .prepare(
      "INSERT INTO journal_entries (date, memo, ref_type, ref_id, created_at) VALUES (?,?,?,?,?)",
    )
    .run(e.date, e.memo, e.refType ?? null, e.refId ?? null, nowIso());
  const id = Number(r.lastInsertRowid);
  const ins = db.prepare(
    "INSERT INTO journal_lines (entry_id, account, debit_cents, credit_cents) VALUES (?,?,?,?)",
  );
  for (const l of e.lines) ins.run(id, l.account, l.debit ?? 0, l.credit ?? 0);
  return id;
}

/** Estorna um lançamento criando o espelho dele. O original permanece intacto. */
export function reverseEntry(db: DB, entryId: number, date: string, memo?: string): number {
  const entry = db.prepare("SELECT * FROM journal_entries WHERE id = ?").get(entryId) as
    | { id: number; memo: string; reversed_by: number | null; reversal_of: number | null; ref_type: string | null; ref_id: number | null }
    | undefined;
  if (!entry) throw new LedgerError(`Lançamento ${entryId} não existe`);
  if (entry.reversed_by) throw new LedgerError(`Lançamento ${entryId} já foi estornado`);
  if (entry.reversal_of) throw new LedgerError("Não se estorna um estorno; lance de novo");
  const lines = db
    .prepare("SELECT account, debit_cents, credit_cents FROM journal_lines WHERE entry_id = ?")
    .all(entryId) as { account: Account; debit_cents: number; credit_cents: number }[];
  const revId = postEntry(db, {
    date,
    memo: memo ?? `Estorno: ${entry.memo}`,
    refType: entry.ref_type ?? undefined,
    refId: entry.ref_id ?? undefined,
    lines: lines.map((l) => ({ account: l.account, debit: l.credit_cents, credit: l.debit_cents })),
  });
  db.prepare("UPDATE journal_entries SET reversal_of = ? WHERE id = ?").run(entryId, revId);
  db.prepare("UPDATE journal_entries SET reversed_by = ? WHERE id = ?").run(revId, entryId);
  return revId;
}

/** Saldo pela natureza da conta (positivo = saldo "normal"). */
export function balance(db: DB, account: Account, opts: { from?: string; to?: string } = {}): Cents {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(l.debit_cents),0) AS d, COALESCE(SUM(l.credit_cents),0) AS c
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
       WHERE l.account = ? AND e.date >= ? AND e.date <= ?`,
    )
    .get(account, opts.from ?? "0000-01-01", opts.to ?? "9999-12-31") as { d: number; c: number };
  return ACCOUNTS[account].nature === "D" ? row.d - row.c : row.c - row.d;
}

export function trialBalance(db: DB) {
  return (Object.keys(ACCOUNTS) as Account[]).map((a) => ({
    account: a,
    ...ACCOUNTS[a],
    balance: balance(db, a),
  }));
}
