import type { DB } from "../db";
import { nowIso } from "./dates";

export class BusinessError extends Error {}

export interface Company {
  id: number;
  name: string;
  trade_name: string;
  cnpj: string;
  regime: string;
  simples_rate_bp: number;
  city: string;
  uf: string;
}

export interface Party {
  id: number;
  kind: "cliente" | "fornecedor";
  name: string;
  doc: string;
  email: string | null;
  phone: string | null;
  city: string | null;
}

export interface Product {
  id: number;
  sku: string;
  name: string;
  kind: "produto" | "servico";
  unit: string;
  price_cents: number;
  ncm: string | null;
  service_code: string | null;
  iss_rate_bp: number | null;
}

export interface Title {
  id: number;
  type: "receber" | "pagar";
  party_id: number;
  party_name: string;
  party_doc?: string;
  description: string;
  category: string;
  issue_date: string;
  due_date: string;
  amount_cents: number;
  status: "aberto" | "pago" | "cancelado";
  paid_at: string | null;
  document: string | null;
  origin_type: string | null;
  origin_id: number | null;
  entry_id: number | null;
  settle_entry_id: number | null;
  last_reminder_at: string | null;
}

export interface OrderRow {
  id: number;
  number: number;
  party_id: number;
  party_name: string;
  date: string;
  status: "aberto" | "faturado" | "cancelado";
  payment_days: number;
  notes: string | null;
  total_cents: number;
  item_count: number;
}

export interface OrderItem {
  id: number;
  product_id: number;
  sku: string;
  name: string;
  kind: "produto" | "servico";
  unit: string;
  qty: number;
  unit_cents: number;
  total_cents: number;
  iss_rate_bp: number | null;
}

export interface QuoteRow {
  id: number;
  number: number;
  party_id: number;
  party_name: string;
  date: string;
  valid_until: string;
  status: "aberto" | "aprovado" | "recusado";
  payment_days: number;
  notes: string | null;
  order_id: number | null;
  order_number: number | null;
  refusal_reason: string | null;
  sent_at: string | null;
  total_cents: number;
  item_count: number;
}

/** Situação para exibição: orçamento aberto com validade passada aparece como "vencido". */
export type QuoteSituation = QuoteRow["status"] | "vencido";

export const quoteSituation = (q: Pick<QuoteRow, "status" | "valid_until">, today: string): QuoteSituation =>
  q.status === "aberto" && q.valid_until < today ? "vencido" : q.status;

export interface FiscalDoc {
  id: number;
  kind: "NF-e" | "NFS-e";
  number: number;
  series: string;
  order_id: number | null;
  order_number: number | null;
  party_id: number;
  party_name: string;
  issued_at: string;
  total_cents: number;
  taxes_json: string;
  status: "autorizada" | "cancelada";
  protocol: string;
  access_key: string;
}

export interface BankTxn {
  id: number;
  date: string;
  description: string;
  amount_cents: number;
  fitid: string;
  status: "pendente" | "conciliado" | "ignorado";
  title_id: number | null;
  entry_id: number | null;
  batch: string | null;
}

export interface InboxItem {
  id: number;
  kind: string;
  agent: string;
  title: string;
  detail: string;
  evidence_json: string | null;
  proposal_json: string | null;
  alternatives_json: string | null;
  status: "pendente" | "aprovado" | "rejeitado";
  created_at: string;
  resolved_at: string | null;
}

export interface Activity {
  id: number;
  at: string;
  actor: string;
  channel: string;
  action: string;
  summary: string;
  link: string | null;
  undo_json: string | null;
  undone_at: string | null;
}

export function company(db: DB): Company {
  return db.prepare("SELECT * FROM company LIMIT 1").get() as unknown as Company;
}

export function nextSeq(db: DB, name: string): number {
  const row = db.prepare("SELECT value FROM seq WHERE name = ?").get(name) as { value: number } | undefined;
  if (!row) throw new Error(`Sequência ${name} não configurada`);
  db.prepare("UPDATE seq SET value = value + 1 WHERE name = ?").run(name);
  return row.value + 1;
}

/** Próximo número da sequência, sem consumir (para a prévia). */
export function nextSeqPeek(db: DB, name: string): number {
  const row = db.prepare("SELECT value FROM seq WHERE name = ?").get(name) as { value: number } | undefined;
  if (!row) throw new Error(`Sequência ${name} não configurada`);
  return row.value + 1;
}

// ---------- Cadastros ----------

export function listParties(db: DB, kind?: Party["kind"]): Party[] {
  return (kind
    ? db.prepare("SELECT * FROM parties WHERE kind = ? ORDER BY name").all(kind)
    : db.prepare("SELECT * FROM parties ORDER BY kind, name").all()) as unknown as Party[];
}

export function getParty(db: DB, id: number): Party {
  const p = db.prepare("SELECT * FROM parties WHERE id = ?").get(id) as unknown as Party | undefined;
  if (!p) throw new BusinessError(`Cadastro ${id} não encontrado`);
  return p;
}

const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Busca por nome/documento. Nunca escolhe sozinha entre vários resultados. */
export function findParties(db: DB, query: string, kind?: Party["kind"]): Party[] {
  const q = norm(query);
  const digits = query.replace(/\D/g, "");
  return listParties(db, kind).filter(
    (p) =>
      norm(p.name).includes(q) ||
      (digits.length >= 4 && p.doc.replace(/\D/g, "").includes(digits)) ||
      q.split(/\s+/).every((w) => w.length > 2 && norm(p.name).includes(w)),
  );
}

export function resolveParty(db: DB, query: string | number, kind?: Party["kind"]): Party {
  if (typeof query === "number" || /^\d+$/.test(String(query))) {
    const p = getParty(db, Number(query));
    if (kind && p.kind !== kind) throw new BusinessError(`${p.name} não é ${kind}`);
    return p;
  }
  const found = findParties(db, String(query), kind);
  if (found.length === 0)
    throw new BusinessError(`Nenhum ${kind ?? "cadastro"} encontrado para "${query}"`);
  if (found.length > 1)
    throw new BusinessError(
      `"${query}" é ambíguo: ${found.map((p) => `${p.name} (id ${p.id})`).join(", ")}. Especifique qual.`,
    );
  return found[0];
}

export function listProducts(db: DB): Product[] {
  return db.prepare("SELECT * FROM products ORDER BY kind, name").all() as unknown as Product[];
}

export function getProduct(db: DB, id: number): Product {
  const p = db.prepare("SELECT * FROM products WHERE id = ?").get(id) as unknown as Product | undefined;
  if (!p) throw new BusinessError(`Produto ${id} não encontrado`);
  return p;
}

export function resolveProduct(db: DB, query: string | number): Product {
  if (typeof query === "number" || /^\d+$/.test(String(query))) {
    const p = db.prepare("SELECT * FROM products WHERE id = ?").get(Number(query)) as unknown as Product | undefined;
    if (!p) throw new BusinessError(`Produto ${query} não encontrado`);
    return p;
  }
  const q = norm(String(query));
  const all = listProducts(db);
  const exact = all.filter((p) => norm(p.sku) === q || norm(p.name) === q);
  if (exact.length === 1) return exact[0];
  const found = all.filter((p) => norm(p.name).includes(q) || q.split(/\s+/).every((w) => norm(p.name).includes(w)));
  if (found.length === 0) throw new BusinessError(`Produto/serviço "${query}" não encontrado`);
  if (found.length > 1)
    throw new BusinessError(`"${query}" é ambíguo: ${found.map((p) => `${p.name} (${p.sku})`).join(", ")}`);
  return found[0];
}

// ---------- Vendas ----------

const ORDER_SELECT = `
  SELECT o.*, p.name AS party_name,
    COALESCE((SELECT SUM(total_cents) FROM order_items i WHERE i.order_id = o.id),0) AS total_cents,
    (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id) AS item_count
  FROM orders o JOIN parties p ON p.id = o.party_id`;

export function listOrders(db: DB, status?: OrderRow["status"]): OrderRow[] {
  return (status
    ? db.prepare(`${ORDER_SELECT} WHERE o.status = ? ORDER BY o.number DESC`).all(status)
    : db.prepare(`${ORDER_SELECT} ORDER BY o.number DESC`).all()) as unknown as OrderRow[];
}

export function getOrder(db: DB, number: number): OrderRow & { items: OrderItem[] } {
  const o = db.prepare(`${ORDER_SELECT} WHERE o.number = ?`).get(number) as unknown as OrderRow | undefined;
  if (!o) throw new BusinessError(`Pedido ${number} não existe`);
  const items = db
    .prepare(
      `SELECT i.id, i.product_id, p.sku, p.name, p.kind, p.unit, i.qty, i.unit_cents, i.total_cents, p.iss_rate_bp
       FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = ? ORDER BY i.id`,
    )
    .all(o.id) as unknown as OrderItem[];
  return { ...o, items };
}

// ---------- Orçamentos ----------

const QUOTE_SELECT = `
  SELECT q.*, p.name AS party_name, o.number AS order_number,
    COALESCE((SELECT SUM(total_cents) FROM quote_items i WHERE i.quote_id = q.id),0) AS total_cents,
    (SELECT COUNT(*) FROM quote_items i WHERE i.quote_id = q.id) AS item_count
  FROM quotes q JOIN parties p ON p.id = q.party_id LEFT JOIN orders o ON o.id = q.order_id`;

export function listQuotes(db: DB, status?: QuoteRow["status"]): QuoteRow[] {
  return plain<QuoteRow>(
    status
      ? db.prepare(`${QUOTE_SELECT} WHERE q.status = ? ORDER BY q.number DESC`).all(status)
      : db.prepare(`${QUOTE_SELECT} ORDER BY q.number DESC`).all(),
  );
}

export function getQuote(db: DB, number: number): QuoteRow & { items: OrderItem[] } {
  const q = db.prepare(`${QUOTE_SELECT} WHERE q.number = ?`).get(number) as unknown as QuoteRow | undefined;
  if (!q) throw new BusinessError(`Orçamento ${number} não existe`);
  const items = db
    .prepare(
      `SELECT i.id, i.product_id, p.sku, p.name, p.kind, p.unit, i.qty, i.unit_cents, i.total_cents, p.iss_rate_bp
       FROM quote_items i JOIN products p ON p.id = i.product_id WHERE i.quote_id = ? ORDER BY i.id`,
    )
    .all(q.id) as unknown as OrderItem[];
  return { ...q, items: plain<OrderItem>(items) };
}

// ---------- Fiscal ----------

const DOC_SELECT = `
  SELECT f.*, p.name AS party_name, o.number AS order_number
  FROM fiscal_docs f JOIN parties p ON p.id = f.party_id LEFT JOIN orders o ON o.id = f.order_id`;

export function listFiscalDocs(db: DB): FiscalDoc[] {
  return db.prepare(`${DOC_SELECT} ORDER BY f.issued_at DESC, f.id DESC`).all() as unknown as FiscalDoc[];
}

export function docsForOrder(db: DB, orderId: number): FiscalDoc[] {
  return db.prepare(`${DOC_SELECT} WHERE f.order_id = ? ORDER BY f.id`).all(orderId) as unknown as FiscalDoc[];
}

// ---------- Financeiro ----------

const TITLE_SELECT = `SELECT t.*, p.name AS party_name, p.doc AS party_doc FROM titles t JOIN parties p ON p.id = t.party_id`;

export interface TitleFilter {
  type?: Title["type"];
  status?: Title["status"];
  from?: string;
  to?: string;
  partyId?: number;
  overdueAt?: string;
}

export function listTitles(db: DB, f: TitleFilter = {}): Title[] {
  const where: string[] = [];
  const args: (string | number)[] = [];
  const add = (clause: string, value: string | number | undefined) => {
    if (value === undefined) return;
    where.push(clause);
    args.push(value);
  };
  add("t.type = ?", f.type);
  add("t.status = ?", f.status);
  add("t.due_date >= ?", f.from);
  add("t.due_date <= ?", f.to);
  add("t.party_id = ?", f.partyId);
  add("t.status = 'aberto' AND t.due_date < ?", f.overdueAt);
  const sql = `${TITLE_SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY t.due_date, t.id`;
  return db.prepare(sql).all(...args) as unknown as Title[];
}

export function getTitle(db: DB, id: number): Title {
  const t = db.prepare(`${TITLE_SELECT} WHERE t.id = ?`).get(id) as unknown as Title | undefined;
  if (!t) throw new BusinessError(`Título ${id} não existe`);
  return t;
}

export function listBankTxns(db: DB, status?: BankTxn["status"]): BankTxn[] {
  return (status
    ? db.prepare("SELECT * FROM bank_txns WHERE status = ? ORDER BY date DESC, id DESC").all(status)
    : db.prepare("SELECT * FROM bank_txns ORDER BY date DESC, id DESC").all()) as unknown as BankTxn[];
}

export function getBankTxn(db: DB, id: number): BankTxn {
  const t = db.prepare("SELECT * FROM bank_txns WHERE id = ?").get(id) as unknown as BankTxn | undefined;
  if (!t) throw new BusinessError(`Transação bancária ${id} não existe`);
  return t;
}

// ---------- Inbox / Atividade ----------

export function addInbox(
  db: DB,
  i: {
    kind: string;
    agent: string;
    title: string;
    detail: string;
    evidence?: unknown;
    proposal?: { action: string; input: unknown; label?: string };
    alternatives?: { action: string; input: unknown; label: string }[];
    createdAt?: string;
  },
): number {
  const r = db
    .prepare(
      `INSERT INTO inbox (kind, agent, title, detail, evidence_json, proposal_json, alternatives_json, status, created_at)
       VALUES (?,?,?,?,?,?,?, 'pendente', ?)`,
    )
    .run(
      i.kind,
      i.agent,
      i.title,
      i.detail,
      i.evidence ? JSON.stringify(i.evidence) : null,
      i.proposal ? JSON.stringify(i.proposal) : null,
      i.alternatives ? JSON.stringify(i.alternatives) : null,
      i.createdAt ?? nowIso(),
    );
  return Number(r.lastInsertRowid);
}

/** node:sqlite devolve objetos sem protótipo; componentes cliente exigem objetos simples. */
const plain = <T>(rows: unknown[]): T[] => rows.map((r) => ({ ...(r as object) }) as T);

export function listInbox(db: DB, status: InboxItem["status"] = "pendente"): InboxItem[] {
  return plain<InboxItem>(
    db.prepare("SELECT * FROM inbox WHERE status = ? ORDER BY created_at DESC, id DESC").all(status),
  );
}

export function getInbox(db: DB, id: number): InboxItem {
  const i = db.prepare("SELECT * FROM inbox WHERE id = ?").get(id) as unknown as InboxItem | undefined;
  if (!i) throw new BusinessError(`Item ${id} da inbox não existe`);
  return i;
}

export function resolveInbox(db: DB, id: number, status: "aprovado" | "rejeitado") {
  db.prepare("UPDATE inbox SET status = ?, resolved_at = ? WHERE id = ?").run(status, nowIso(), id);
}

export function logActivity(
  db: DB,
  a: {
    actor: string;
    channel: string;
    action: string;
    summary: string;
    link?: string;
    undo?: { action: string; input: unknown } | null;
    at?: string;
  },
): number {
  const r = db
    .prepare(
      "INSERT INTO activity (at, actor, channel, action, summary, link, undo_json) VALUES (?,?,?,?,?,?,?)",
    )
    .run(
      a.at ?? nowIso(),
      a.actor,
      a.channel,
      a.action,
      a.summary,
      a.link ?? null,
      a.undo ? JSON.stringify(a.undo) : null,
    );
  return Number(r.lastInsertRowid);
}

export function listActivity(db: DB, limit = 50): Activity[] {
  return plain<Activity>(db.prepare("SELECT * FROM activity ORDER BY at DESC, id DESC LIMIT ?").all(limit));
}
