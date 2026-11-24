import { describe, expect, it } from "vitest";
import { createMemoryDb } from "../lib/db";
import { today } from "../lib/core/dates";
import { approveQuote, createQuote, quoteMessage, refuseQuote, reopenQuote, undoApproval } from "../lib/core/quotes";
import { updateProduct } from "../lib/core/registry";
import { getOrder, getQuote, listQuotes, quoteSituation } from "../lib/core/repo";
import { invoiceOrder } from "../lib/core/sales";

describe("orçamentos", () => {
  it("seed tem um aberto, um vencido e um recusado", () => {
    const db = createMemoryDb();
    const sits = listQuotes(db).map((q) => [q.number, quoteSituation(q, today())]);
    expect(sits).toEqual([
      [303, "recusado"],
      [302, "vencido"],
      [301, "aberto"],
    ]);
  });

  it("aprovação vira pedido com os preços do orçamento, mesmo após reajuste", () => {
    const db = createMemoryDb();
    const n = createQuote(db, { customer: "Academia", items: [{ product: "MON-24", qty: 2 }], date: today() });
    const mon = db.prepare("SELECT id FROM products WHERE sku = 'MON-24'").get() as { id: number };
    updateProduct(db, mon.id, { price_cents: 99900 });
    const pedido = approveQuote(db, n, today());
    const o = getOrder(db, pedido);
    expect(o.items[0].unit_cents).toBe(89900);
    expect(o.notes).toMatch(`orçamento ${n}`);
    expect(getQuote(db, n).order_number).toBe(pedido);
    expect(() => approveQuote(db, n, today())).toThrow(/aprovado/);
  });

  it("desfazer a aprovação cancela o pedido e reabre; não depois de faturado", () => {
    const db = createMemoryDb();
    const pedido = approveQuote(db, 301, today());
    undoApproval(db, 301);
    expect(getOrder(db, pedido).status).toBe("cancelado");
    expect(getQuote(db, 301).status).toBe("aberto");
    const p2 = approveQuote(db, 301, today());
    invoiceOrder(db, p2, today());
    expect(() => undoApproval(db, 301)).toThrow(/faturamento/);
  });

  it("recusar e reabrir", () => {
    const db = createMemoryDb();
    refuseQuote(db, 301, "preço");
    expect(getQuote(db, 301).refusal_reason).toBe("preço");
    expect(() => refuseQuote(db, 301)).toThrow(/recusado/);
    reopenQuote(db, 301);
    expect(getQuote(db, 301).status).toBe("aberto");
  });

  it("reenvio de orçamento vencido renova a validade", () => {
    const db = createMemoryDb();
    const m = quoteMessage(db, 302, "whatsapp", today());
    expect(m.expired).toBe(true);
    expect(m.validUntil > today()).toBe(true);
    expect(m.body).toMatch(/Renovamos o orçamento 302/);
  });
});
