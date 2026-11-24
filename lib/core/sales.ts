import type { DB } from "../db";
import { addDays } from "./dates";
import { postEntry, reverseEntry, type Line } from "./ledger";
import type { Cents } from "./money";
import {
  BusinessError,
  company,
  docsForOrder,
  getOrder,
  nextSeq,
  resolveParty,
  resolveProduct,
  type FiscalDoc,
  type OrderItem,
} from "./repo";
import { computeTaxes, type TaxResult } from "./tax";

export interface NewOrderInput {
  customer: string | number;
  items: { product: string | number; qty: number; unitCents?: Cents }[];
  date: string;
  paymentDays?: number;
  notes?: string;
}

export function buildOrderDraft(db: DB, input: NewOrderInput) {
  if (input.items.length === 0) throw new BusinessError("Pedido sem itens");
  const customer = resolveParty(db, input.customer, "cliente");
  const items = input.items.map((i) => {
    if (!Number.isInteger(i.qty) || i.qty <= 0) throw new BusinessError("Quantidade deve ser inteira e positiva");
    const p = resolveProduct(db, i.product);
    const unit = i.unitCents ?? p.price_cents;
    return { product: p, qty: i.qty, unit_cents: unit, total_cents: unit * i.qty };
  });
  const total = items.reduce((s, i) => s + i.total_cents, 0);
  return { customer, items, total, paymentDays: input.paymentDays ?? 14 };
}

export function createOrder(db: DB, input: NewOrderInput): number {
  const d = buildOrderDraft(db, input);
  const number = nextSeq(db, "pedido");
  const r = db
    .prepare("INSERT INTO orders (number, party_id, date, status, payment_days, notes) VALUES (?,?,?, 'aberto', ?, ?)")
    .run(number, d.customer.id, input.date, d.paymentDays, input.notes ?? null);
  const orderId = Number(r.lastInsertRowid);
  const ins = db.prepare(
    "INSERT INTO order_items (order_id, product_id, qty, unit_cents, total_cents) VALUES (?,?,?,?,?)",
  );
  for (const i of d.items) ins.run(orderId, i.product.id, i.qty, i.unit_cents, i.total_cents);
  return number;
}

export function cancelOrder(db: DB, number: number) {
  const o = getOrder(db, number);
  if (o.status !== "aberto") throw new BusinessError(`Pedido ${number} está ${o.status}; só pedidos abertos podem ser cancelados`);
  db.prepare("UPDATE orders SET status = 'cancelado' WHERE id = ?").run(o.id);
}

export interface InvoicePlanDoc {
  kind: "NF-e" | "NFS-e";
  items: OrderItem[];
  total: Cents;
  taxes: TaxResult;
  dueDate: string;
}

/** Calcula, sem gravar, o que o faturamento do pedido vai gerar. */
export function planInvoice(db: DB, number: number, date: string) {
  const order = getOrder(db, number);
  if (order.status === "faturado") throw new BusinessError(`Pedido ${number} já foi faturado`);
  if (order.status === "cancelado") throw new BusinessError(`Pedido ${number} está cancelado`);
  if (order.items.length === 0) throw new BusinessError(`Pedido ${number} não tem itens`);
  const c = company(db);
  const groups: Record<"NF-e" | "NFS-e", OrderItem[]> = { "NF-e": [], "NFS-e": [] };
  for (const i of order.items) groups[i.kind === "produto" ? "NF-e" : "NFS-e"].push(i);
  const docs: InvoicePlanDoc[] = [];
  for (const kind of ["NF-e", "NFS-e"] as const) {
    const items = groups[kind];
    if (!items.length) continue;
    const total = items.reduce((s, i) => s + i.total_cents, 0);
    const issRate = items.find((i) => i.iss_rate_bp)?.iss_rate_bp ?? undefined;
    docs.push({
      kind,
      items,
      total,
      taxes: computeTaxes(kind, total, { simplesRateBp: c.simples_rate_bp, issRateBp: issRate }),
      dueDate: addDays(date, order.payment_days),
    });
  }
  return { order, docs };
}

function fakeAccessKey(c: { cnpj: string }, kind: string, number: number, date: string): string {
  const base = `35${date.slice(2, 4)}${date.slice(5, 7)}${c.cnpj.replace(/\D/g, "")}${kind === "NF-e" ? "55" : "99"}001${String(number).padStart(9, "0")}1`;
  let key = base.padEnd(43, "0").slice(0, 43);
  // dígito verificador módulo 11 (como na NF-e real)
  let sum = 0;
  let w = 2;
  for (let i = key.length - 1; i >= 0; i--) {
    sum += Number(key[i]) * w;
    w = w === 9 ? 2 : w + 1;
  }
  const dv = sum % 11 < 2 ? 0 : 11 - (sum % 11);
  key += dv;
  return key;
}

/** Fatura o pedido: emite documento(s) fiscal(is) SIMULADO(S), gera contas a receber e lança no razão. */
export function invoiceOrder(db: DB, number: number, date: string): FiscalDoc[] {
  const { order, docs } = planInvoice(db, number, date);
  const c = company(db);
  const created: number[] = [];
  for (const d of docs) {
    const docNumber = nextSeq(db, d.kind === "NF-e" ? "nfe" : "nfse");
    const protocol = `SIM${date.replace(/-/g, "")}${String(docNumber).padStart(6, "0")}`;
    const r = db
      .prepare(
        `INSERT INTO fiscal_docs (kind, number, series, order_id, party_id, issued_at, total_cents, taxes_json, status, protocol, access_key)
         VALUES (?,?,?,?,?,?,?,?, 'autorizada', ?, ?)`,
      )
      .run(d.kind, docNumber, "1", order.id, order.party_id, date, d.total, JSON.stringify(d.taxes), protocol, fakeAccessKey(c, d.kind, docNumber, date));
    const docId = Number(r.lastInsertRowid);
    created.push(docId);

    const revenue = d.kind === "NF-e" ? "receita_produtos" : "receita_servicos";
    const lines: Line[] = [
      { account: "clientes", debit: d.total },
      { account: revenue, credit: d.total },
    ];
    if (d.taxes.das_provision > 0) {
      lines.push({ account: "deducoes", debit: d.taxes.das_provision });
      lines.push({ account: "impostos_recolher", credit: d.taxes.das_provision });
    }
    const entryId = postEntry(db, {
      date,
      memo: `${d.kind} ${docNumber} — pedido ${order.number} — ${order.party_name}`,
      refType: "fiscal_doc",
      refId: docId,
      lines,
    });
    db.prepare(
      `INSERT INTO titles (type, party_id, description, category, issue_date, due_date, amount_cents, status, document, origin_type, origin_id, entry_id)
       VALUES ('receber', ?, ?, ?, ?, ?, ?, 'aberto', ?, 'fiscal_doc', ?, ?)`,
    ).run(
      order.party_id,
      `Pedido ${order.number} — ${d.kind} ${docNumber}`,
      d.kind === "NF-e" ? "Venda de produtos" : "Prestação de serviços",
      date,
      d.dueDate,
      d.total,
      `${d.kind} ${docNumber}`,
      docId,
      entryId,
    );
  }
  db.prepare("UPDATE orders SET status = 'faturado' WHERE id = ?").run(order.id);
  return docsForOrder(db, order.id).filter((d) => created.includes(d.id));
}

/** Cancela o faturamento: cancela as notas, estorna os lançamentos e reabre o pedido. */
export function cancelInvoicing(db: DB, number: number, date: string) {
  const order = getOrder(db, number);
  const docs = docsForOrder(db, order.id).filter((d) => d.status === "autorizada");
  if (!docs.length) throw new BusinessError(`Pedido ${number} não tem nota autorizada`);
  for (const d of docs) {
    const title = db
      .prepare("SELECT * FROM titles WHERE origin_type = 'fiscal_doc' AND origin_id = ?")
      .get(d.id) as { id: number; status: string; entry_id: number } | undefined;
    if (title?.status === "pago")
      throw new BusinessError(`${d.kind} ${d.number} já foi recebida; estorne o recebimento antes de cancelar`);
    if (title) {
      reverseEntry(db, title.entry_id, date, `Cancelamento ${d.kind} ${d.number}`);
      db.prepare("UPDATE titles SET status = 'cancelado' WHERE id = ?").run(title.id);
    }
    db.prepare("UPDATE fiscal_docs SET status = 'cancelada' WHERE id = ?").run(d.id);
  }
  db.prepare("UPDATE orders SET status = 'aberto' WHERE id = ?").run(order.id);
  return docs;
}
