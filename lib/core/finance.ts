import type { DB } from "../db";
import { fmtDate } from "./dates";
import { postEntry, reverseEntry, type Account } from "./ledger";
import { assertCents, brl, type Cents } from "./money";
import { BusinessError, getBankTxn, getTitle, resolveParty, type BankTxn } from "./repo";

export const PAYABLE_CATEGORIES: Record<string, Account> = {
  "Compras de mercadorias": "custo_mercadorias",
  "Aluguel": "despesas",
  "Energia": "despesas",
  "Telefonia e internet": "despesas",
  "Serviços contábeis": "despesas",
  "Software": "despesas",
  "Impostos": "impostos_recolher",
  "Tarifas bancárias": "tarifas",
  "Outras despesas": "despesas",
};

export interface NewPayable {
  supplier: string | number;
  description: string;
  category: string;
  issueDate: string;
  dueDate: string;
  amountCents: Cents;
  document?: string;
  originType?: string;
}

export function createPayable(db: DB, p: NewPayable): number {
  assertCents(p.amountCents);
  if (p.amountCents <= 0) throw new BusinessError("Valor deve ser positivo");
  const supplier = resolveParty(db, p.supplier, "fornecedor");
  const account = PAYABLE_CATEGORIES[p.category];
  if (!account) throw new BusinessError(`Categoria desconhecida: ${p.category}`);
  if (p.document) {
    const dup = db
      .prepare("SELECT id FROM titles WHERE type='pagar' AND party_id=? AND document=? AND status!='cancelado'")
      .get(supplier.id, p.document);
    if (dup) throw new BusinessError(`Já existe conta a pagar de ${supplier.name} com o documento ${p.document}`);
  }
  const r = db
    .prepare(
      `INSERT INTO titles (type, party_id, description, category, issue_date, due_date, amount_cents, status, document, origin_type)
       VALUES ('pagar', ?, ?, ?, ?, ?, ?, 'aberto', ?, ?)`,
    )
    .run(supplier.id, p.description, p.category, p.issueDate, p.dueDate, p.amountCents, p.document ?? null, p.originType ?? "manual");
  const id = Number(r.lastInsertRowid);
  // Impostos já provisionados: a conta a pagar só baixa o passivo, sem novo lançamento de despesa.
  if (account !== "impostos_recolher") {
    const entryId = postEntry(db, {
      date: p.issueDate,
      memo: `${p.description} — ${supplier.name}`,
      refType: "title",
      refId: id,
      lines: [
        { account, debit: p.amountCents },
        { account: "fornecedores", credit: p.amountCents },
      ],
    });
    db.prepare("UPDATE titles SET entry_id = ? WHERE id = ?").run(entryId, id);
  }
  return id;
}

export function cancelTitle(db: DB, id: number, date: string) {
  const t = getTitle(db, id);
  if (t.status !== "aberto") throw new BusinessError(`Título ${id} está ${t.status}; só títulos em aberto podem ser cancelados`);
  if (t.origin_type === "fiscal_doc") throw new BusinessError("Título de nota fiscal: cancele o faturamento do pedido");
  if (t.entry_id) reverseEntry(db, t.entry_id, date, `Cancelamento: ${t.description}`);
  db.prepare("UPDATE titles SET status = 'cancelado' WHERE id = ?").run(id);
}

/** Baixa (recebimento/pagamento) total de um título, movimentando o banco. */
export function settleTitle(db: DB, id: number, date: string, bankTxnId?: number) {
  const t = getTitle(db, id);
  if (t.status !== "aberto") throw new BusinessError(`Título ${id} já está ${t.status}`);
  const passiveAccount: Account = t.category === "Impostos" ? "impostos_recolher" : "fornecedores";
  const lines =
    t.type === "receber"
      ? [
          { account: "banco" as Account, debit: t.amount_cents },
          { account: "clientes" as Account, credit: t.amount_cents },
        ]
      : [
          { account: passiveAccount, debit: t.amount_cents },
          { account: "banco" as Account, credit: t.amount_cents },
        ];
  const entryId = postEntry(db, {
    date,
    memo: `${t.type === "receber" ? "Recebimento" : "Pagamento"}: ${t.description} — ${t.party_name}`,
    refType: "title",
    refId: id,
    lines,
  });
  db.prepare("UPDATE titles SET status='pago', paid_at=?, settle_entry_id=? WHERE id=?").run(date, entryId, id);
  if (bankTxnId) {
    db.prepare("UPDATE bank_txns SET status='conciliado', title_id=?, entry_id=? WHERE id=?").run(id, entryId, bankTxnId);
  }
  return entryId;
}

/** Estorna a baixa: o título volta a ficar em aberto. */
export function unsettleTitle(db: DB, id: number, date: string) {
  const t = getTitle(db, id);
  if (t.status !== "pago" || !t.settle_entry_id) throw new BusinessError(`Título ${id} não está baixado`);
  reverseEntry(db, t.settle_entry_id, date, `Estorno da baixa: ${t.description}`);
  db.prepare("UPDATE titles SET status='aberto', paid_at=NULL, settle_entry_id=NULL WHERE id=?").run(id);
  db.prepare("UPDATE bank_txns SET status='pendente', title_id=NULL, entry_id=NULL WHERE title_id=?").run(id);
}

// ---------- Conciliação bancária ----------

/** Recusa tratar de novo: diz qual transação, como foi tratada e como voltar atrás. */
function alreadyHandled(tx: BankTxn) {
  const state = tx.status === "ignorado" ? "ignorada" : "conciliada";
  return new BusinessError(
    `A transação "${tx.description}" de ${brl(Math.abs(tx.amount_cents))} em ${fmtDate(tx.date)} já foi ${state}. Para tratar de novo, desfaça em Atividade.`,
  );
}

export function reconcileTxn(db: DB, txnId: number, titleId: number) {
  const tx = getBankTxn(db, txnId);
  const t = getTitle(db, titleId);
  if (tx.status !== "pendente") throw alreadyHandled(tx);
  const expectedType = tx.amount_cents > 0 ? "receber" : "pagar";
  if (t.type !== expectedType)
    throw new BusinessError(`Transação de ${tx.amount_cents > 0 ? "entrada" : "saída"} não pode baixar título a ${t.type}`);
  if (Math.abs(tx.amount_cents) !== t.amount_cents)
    throw new BusinessError("Valor da transação diferente do título (baixa parcial não suportada na demo)");
  return settleTitle(db, titleId, tx.date, txnId);
}

/** Lança diretamente uma saída do extrato como despesa (ex.: tarifa). */
export function classifyTxn(db: DB, txnId: number, category: string) {
  const tx = getBankTxn(db, txnId);
  if (tx.status !== "pendente") throw alreadyHandled(tx);
  if (tx.amount_cents >= 0) throw new BusinessError("Só saídas podem ser classificadas como despesa");
  const account = PAYABLE_CATEGORIES[category];
  if (!account || account === "impostos_recolher") throw new BusinessError(`Categoria inválida: ${category}`);
  const entryId = postEntry(db, {
    date: tx.date,
    memo: `${category}: ${tx.description}`,
    refType: "bank_txn",
    refId: txnId,
    lines: [
      { account, debit: -tx.amount_cents },
      { account: "banco", credit: -tx.amount_cents },
    ],
  });
  db.prepare("UPDATE bank_txns SET status='conciliado', entry_id=? WHERE id=?").run(entryId, txnId);
}

export function ignoreTxn(db: DB, txnId: number) {
  const tx = getBankTxn(db, txnId);
  if (tx.status !== "pendente") throw alreadyHandled(tx);
  db.prepare("UPDATE bank_txns SET status='ignorado' WHERE id=?").run(txnId);
}

/** Desfaz conciliações (usado pelo botão "desfazer"). */
export function unreconcile(db: DB, txnIds: number[], date: string) {
  for (const id of txnIds) {
    const tx = getBankTxn(db, id);
    if (tx.status === "pendente") continue;
    if (tx.title_id) unsettleTitle(db, tx.title_id, date);
    else if (tx.entry_id) {
      reverseEntry(db, tx.entry_id, date);
      db.prepare("UPDATE bank_txns SET status='pendente', entry_id=NULL WHERE id=?").run(id);
    } else db.prepare("UPDATE bank_txns SET status='pendente' WHERE id=?").run(id);
  }
}
