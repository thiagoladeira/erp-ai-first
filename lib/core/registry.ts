import type { DB } from "../db";
import { sameDoc, validateDoc } from "./docs";
import { assertCents } from "./money";
import { BusinessError, getParty, getProduct, listParties, listProducts, type Party, type Product } from "./repo";

// ---------- Clientes e fornecedores ----------

export interface PartyFields {
  name: string;
  doc: string;
  email?: string | null;
  phone?: string | null;
  city?: string | null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Remove chaves com undefined, para um "patch" não apagar campos que não vieram. */
const defined = <T extends object>(o: T): Partial<T> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

export function checkParty(db: DB, f: PartyFields, selfId?: number, opts = { checkDoc: true }): PartyFields {
  const name = f.name.trim();
  if (name.length < 3) throw new BusinessError("Nome precisa ter pelo menos 3 letras");
  let doc = f.doc;
  if (opts.checkDoc) {
    const d = validateDoc(f.doc);
    if (!d.ok) throw new BusinessError(d.error);
    const dup = listParties(db).find((p) => p.id !== selfId && sameDoc(p.doc, d.formatted));
    if (dup) throw new BusinessError(`${d.kind} ${d.formatted} já está cadastrado para ${dup.name} (${dup.kind})`);
    doc = d.formatted;
  }
  const email = f.email?.trim() || null;
  if (email && !EMAIL.test(email)) throw new BusinessError(`E-mail "${email}" é inválido`);
  return { name, doc, email, phone: f.phone?.trim() || null, city: f.city?.trim() || null };
}

export function createParty(db: DB, kind: Party["kind"], f: PartyFields): number {
  const v = checkParty(db, f);
  const r = db
    .prepare("INSERT INTO parties (kind, name, doc, email, phone, city) VALUES (?,?,?,?,?,?)")
    .run(kind, v.name, v.doc, v.email ?? null, v.phone ?? null, v.city ?? null);
  return Number(r.lastInsertRowid);
}

/** Aplica só os campos informados; o documento só é revalidado se mudou. */
export function updateParty(db: DB, id: number, changes: Partial<PartyFields>): { before: Party; after: Party } {
  const before = { ...getParty(db, id) };
  const merged: PartyFields = { ...before, ...defined(changes) };
  const v = checkParty(db, merged, id, { checkDoc: !sameDoc(merged.doc, before.doc) });
  db.prepare("UPDATE parties SET name = ?, doc = ?, email = ?, phone = ?, city = ? WHERE id = ?").run(
    v.name,
    v.doc,
    v.email ?? null,
    v.phone ?? null,
    v.city ?? null,
    id,
  );
  return { before, after: { ...getParty(db, id) } };
}

/** Só para desfazer um cadastro recém-criado: recusa se já houver movimento. */
export function deleteParty(db: DB, id: number) {
  const p = getParty(db, id);
  const used = (["titles", "orders", "quotes", "fiscal_docs"] as const).some(
    (t) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE party_id = ?`).get(id) as { n: number }).n > 0,
  );
  if (used) throw new BusinessError(`${p.name} já tem pedidos, orçamentos, notas ou títulos; não pode ser excluído`);
  db.prepare("DELETE FROM parties WHERE id = ?").run(id);
  return p;
}

// ---------- Produtos e serviços ----------

export interface ProductFields {
  sku: string;
  name: string;
  kind: Product["kind"];
  unit: string;
  price_cents: number;
  ncm?: string | null;
  service_code?: string | null;
  iss_rate_bp?: number | null;
}

export function checkProduct(db: DB, f: ProductFields, selfId?: number): ProductFields {
  const sku = f.sku.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]{1,19}$/.test(sku)) throw new BusinessError(`SKU "${f.sku}" inválido: use letras, números e hífen (até 20)`);
  const dup = listProducts(db).find((p) => p.id !== selfId && p.sku === sku);
  if (dup) throw new BusinessError(`SKU ${sku} já existe (${dup.name})`);
  const name = f.name.trim();
  if (name.length < 3) throw new BusinessError("Nome precisa ter pelo menos 3 letras");
  const unit = f.unit.trim().toUpperCase();
  if (!unit) throw new BusinessError("Informe a unidade (UN, H, MÊS…)");
  assertCents(f.price_cents);
  if (f.price_cents < 0) throw new BusinessError("Preço não pode ser negativo");
  if (f.kind === "produto") {
    const ncm = (f.ncm ?? "").replace(/\D/g, "");
    if (ncm.length !== 8) throw new BusinessError("Produto precisa de NCM com 8 dígitos (sai em NF-e)");
    return { sku, name, unit, kind: "produto", price_cents: f.price_cents, ncm, service_code: null, iss_rate_bp: null };
  }
  const code = (f.service_code ?? "").trim();
  if (!/^\d{1,2}\.\d{2}$/.test(code)) throw new BusinessError("Serviço precisa do código da lista da LC 116 (ex.: 1.07)");
  const iss = f.iss_rate_bp;
  if (iss == null || !Number.isInteger(iss) || iss < 200 || iss > 500)
    throw new BusinessError("Alíquota de ISS deve ficar entre 2% e 5%");
  return { sku, name, unit, kind: "servico", price_cents: f.price_cents, ncm: null, service_code: code, iss_rate_bp: iss };
}

export function createProduct(db: DB, f: ProductFields): number {
  const v = checkProduct(db, f);
  const r = db
    .prepare("INSERT INTO products (sku, name, kind, unit, price_cents, ncm, service_code, iss_rate_bp) VALUES (?,?,?,?,?,?,?,?)")
    .run(v.sku, v.name, v.kind, v.unit, v.price_cents, v.ncm ?? null, v.service_code ?? null, v.iss_rate_bp ?? null);
  return Number(r.lastInsertRowid);
}

export function updateProduct(db: DB, id: number, changes: Partial<ProductFields>): { before: Product; after: Product } {
  const before = { ...getProduct(db, id) };
  const merged: ProductFields = { ...before, ...defined(changes) };
  const v = checkProduct(db, merged, id);
  db.prepare(
    "UPDATE products SET sku = ?, name = ?, kind = ?, unit = ?, price_cents = ?, ncm = ?, service_code = ?, iss_rate_bp = ? WHERE id = ?",
  ).run(v.sku, v.name, v.kind, v.unit, v.price_cents, v.ncm ?? null, v.service_code ?? null, v.iss_rate_bp ?? null, id);
  return { before, after: { ...getProduct(db, id) } };
}

/** Só para desfazer um produto recém-criado: recusa se já estiver em pedido ou orçamento. */
export function deleteProduct(db: DB, id: number) {
  const p = getProduct(db, id);
  const used = (["order_items", "quote_items"] as const).some(
    (t) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE product_id = ?`).get(id) as { n: number }).n > 0,
  );
  if (used) throw new BusinessError(`${p.name} já está em pedidos ou orçamentos; não pode ser excluído`);
  db.prepare("DELETE FROM products WHERE id = ?").run(id);
  return p;
}
