import { describe, expect, it } from "vitest";
import { createMemoryDb } from "../lib/db";
import { isValidCnpj, isValidCpf, validateDoc } from "../lib/core/docs";
import { createParty, createProduct, deleteParty, deleteProduct, updateParty, updateProduct } from "../lib/core/registry";
import { getParty, getProduct, resolveParty } from "../lib/core/repo";

describe("CPF e CNPJ", () => {
  it("valida dígitos verificadores", () => {
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("11.222.333/0001-82")).toBe(false);
    expect(isValidCnpj("11111111111111")).toBe(false);
    expect(isValidCpf("529.982.247-25")).toBe(true);
    expect(isValidCpf("529.982.247-26")).toBe(false);
    expect(validateDoc("11222333000181")).toEqual({ ok: true, kind: "CNPJ", formatted: "11.222.333/0001-81" });
    expect(validateDoc("123").ok).toBe(false);
  });
  it("os CNPJs da empresa de demonstração são válidos", () => {
    const db = createMemoryDb();
    const docs = db.prepare("SELECT doc FROM parties").all() as { doc: string }[];
    for (const { doc } of docs) expect(validateDoc(doc).ok, doc).toBe(true);
  });
});

describe("cadastros", () => {
  it("recusa documento inválido ou já cadastrado", () => {
    const db = createMemoryDb();
    expect(() => createParty(db, "cliente", { name: "Farmácia Vida", doc: "11.222.333/0001-82" })).toThrow(/inválido/);
    const clinica = resolveParty(db, "Clínica");
    expect(() => createParty(db, "cliente", { name: "Outra", doc: clinica.doc })).toThrow(/já está cadastrado/);
    expect(() => createParty(db, "cliente", { name: "Farmácia Vida", doc: "11222333000181", email: "x@" })).toThrow(/E-mail/);
  });
  it("cria formatado e exclui só sem movimento", () => {
    const db = createMemoryDb();
    const id = createParty(db, "cliente", { name: "Farmácia Vida", doc: "11222333000181" });
    expect(getParty(db, id).doc).toBe("11.222.333/0001-81");
    deleteParty(db, id);
    expect(() => getParty(db, id)).toThrow();
    expect(() => deleteParty(db, resolveParty(db, "Clínica").id)).toThrow(/não pode ser excluído/);
  });
  it("edição aplica só os campos informados e pode voltar", () => {
    const db = createMemoryDb();
    const p = resolveParty(db, "Restaurante");
    const { before, after } = updateParty(db, p.id, { email: "novo@sabordaterra.com.br" });
    expect(after.email).toBe("novo@sabordaterra.com.br");
    expect(after.phone).toBe(before.phone);
    updateParty(db, p.id, { email: before.email });
    expect(getParty(db, p.id).email).toBe(before.email);
  });
});

describe("produtos e serviços", () => {
  it("exige NCM para produto e ISS válido para serviço", () => {
    const db = createMemoryDb();
    const base = { sku: "CAB-HDMI", name: "Cabo HDMI 2m", unit: "UN", price_cents: 4990 };
    expect(() => createProduct(db, { ...base, kind: "produto" })).toThrow(/NCM/);
    expect(() => createProduct(db, { ...base, sku: "SRV-X", kind: "servico", service_code: "1.07", iss_rate_bp: 100 })).toThrow(/ISS/);
    expect(() => createProduct(db, { ...base, sku: "MON-24", kind: "produto", ncm: "85444200" })).toThrow(/já existe/);
    const id = createProduct(db, { ...base, kind: "produto", ncm: "8544.42.00" });
    expect(getProduct(db, id).ncm).toBe("85444200");
    deleteProduct(db, id);
  });
  it("não exclui item que já está em pedido", () => {
    const db = createMemoryDb();
    const mon = db.prepare("SELECT id FROM products WHERE sku = 'MON-24'").get() as { id: number };
    expect(() => deleteProduct(db, mon.id)).toThrow(/não pode ser excluído/);
    const { after } = updateProduct(db, mon.id, { price_cents: 94990 });
    expect(after.price_cents).toBe(94990);
    expect(after.ncm).toBe("85285200");
  });
});
