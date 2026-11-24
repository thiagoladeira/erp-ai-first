import type { DB } from "../db";
import { addDays, fmtDate, nowIso } from "./dates";
import { brl } from "./money";
import { BusinessError, company, getOrder, getParty, getQuote, nextSeq, quoteSituation } from "./repo";
import { buildOrderDraft, cancelOrder, createOrder, type NewOrderInput } from "./sales";

export interface NewQuoteInput extends NewOrderInput {
  validDays?: number;
}

export function buildQuoteDraft(db: DB, input: NewQuoteInput) {
  const d = buildOrderDraft(db, input);
  const validDays = input.validDays ?? 15;
  if (!Number.isInteger(validDays) || validDays < 1 || validDays > 90) throw new BusinessError("Validade deve ficar entre 1 e 90 dias");
  return { ...d, validUntil: addDays(input.date, validDays) };
}

export function createQuote(db: DB, input: NewQuoteInput): number {
  const d = buildQuoteDraft(db, input);
  const number = nextSeq(db, "orcamento");
  const r = db
    .prepare(
      "INSERT INTO quotes (number, party_id, date, valid_until, status, payment_days, notes) VALUES (?,?,?,?, 'aberto', ?, ?)",
    )
    .run(number, d.customer.id, input.date, d.validUntil, d.paymentDays, input.notes ?? null);
  const quoteId = Number(r.lastInsertRowid);
  const ins = db.prepare("INSERT INTO quote_items (quote_id, product_id, qty, unit_cents, total_cents) VALUES (?,?,?,?,?)");
  for (const i of d.items) ins.run(quoteId, i.product.id, i.qty, i.unit_cents, i.total_cents);
  return number;
}

function openQuote(db: DB, number: number) {
  const q = getQuote(db, number);
  if (q.status !== "aberto") throw new BusinessError(`Orçamento ${number} está ${q.status}`);
  return q;
}

/** Aprovação: vira pedido com os preços combinados no orçamento (não os do catálogo de hoje). */
export function approveQuote(db: DB, number: number, date: string): number {
  const q = openQuote(db, number);
  const orderNumber = createOrder(db, {
    customer: q.party_id,
    items: q.items.map((i) => ({ product: i.product_id, qty: i.qty, unitCents: i.unit_cents })),
    date,
    paymentDays: q.payment_days,
    notes: `Do orçamento ${q.number}${q.notes ? ` · ${q.notes}` : ""}`,
  });
  const order = getOrder(db, orderNumber);
  db.prepare("UPDATE quotes SET status = 'aprovado', order_id = ? WHERE id = ?").run(order.id, q.id);
  return orderNumber;
}

export function undoApproval(db: DB, number: number) {
  const q = getQuote(db, number);
  if (q.status !== "aprovado" || !q.order_number) throw new BusinessError(`Orçamento ${number} não está aprovado`);
  const o = getOrder(db, q.order_number);
  if (o.status !== "aberto")
    throw new BusinessError(`O pedido ${o.number} já está ${o.status}; cancele o faturamento antes de desfazer a aprovação`);
  cancelOrder(db, o.number);
  db.prepare("UPDATE quotes SET status = 'aberto', order_id = NULL WHERE id = ?").run(q.id);
  return o.number;
}

export function refuseQuote(db: DB, number: number, reason?: string) {
  const q = openQuote(db, number);
  db.prepare("UPDATE quotes SET status = 'recusado', refusal_reason = ? WHERE id = ?").run(reason?.trim() || null, q.id);
}

export function reopenQuote(db: DB, number: number) {
  const q = getQuote(db, number);
  if (q.status !== "recusado") throw new BusinessError(`Orçamento ${number} está ${q.status}; só recusados podem ser reabertos`);
  db.prepare("UPDATE quotes SET status = 'aberto', refusal_reason = NULL WHERE id = ?").run(q.id);
}

/** Texto do envio (SIMULADO na demo). Orçamento vencido é reenviado com validade renovada. */
export function quoteMessage(db: DB, number: number, canal: "whatsapp" | "email", today: string) {
  const q = openQuote(db, number);
  const party = getParty(db, q.party_id);
  const c = company(db);
  const expired = quoteSituation(q, today) === "vencido";
  const validUntil = expired ? addDays(today, 15) : q.valid_until;
  const to = canal === "whatsapp" ? party.phone : party.email;
  if (!to) throw new BusinessError(`${party.name} não tem ${canal === "whatsapp" ? "telefone" : "e-mail"} cadastrado`);
  const itens = q.items.map((i) => `• ${i.qty} ${i.unit} ${i.name}: ${brl(i.total_cents)}`).join("\n");
  const body = [
    `Olá, ${party.name.split(" ")[0]}! Aqui é da ${c.trade_name}.`,
    expired ? `Renovamos o orçamento ${q.number}, que tinha vencido, com as mesmas condições:` : `Segue o orçamento ${q.number}:`,
    itens,
    `Total: ${brl(q.total_cents)} · pagamento em ${q.payment_days} dias.`,
    `Válido até ${fmtDate(validUntil)}. Para aprovar, é só responder "aprovado".`,
  ].join("\n");
  return { q, party, to, body, expired, validUntil };
}

export function markQuoteSent(db: DB, number: number, validUntil: string) {
  const q = openQuote(db, number);
  db.prepare("UPDATE quotes SET sent_at = ?, valid_until = ? WHERE id = ?").run(nowIso(), validUntil, q.id);
}
